// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// The one reason-code table. Mirrors circuit/reason-codes-v2.json (a test checks they agree).
/// Code 4 is set by this contract; the circuit never returns it. Code 5 is unused.
library ReasonCodes {
    uint8 internal constant COVERED = 0;
    uint8 internal constant OPENED_ELSEWHERE = 1;
    uint8 internal constant FAULT_TYPE_NOT_COVERED = 2;
    uint8 internal constant LIQUID = 3;
    uint8 internal constant EXPIRED = 4;
    uint8 internal constant PHYSICAL_DAMAGE = 6;
    uint8 internal constant PRE_EXISTING = 7;

    function isCircuitCode(uint8 code) internal pure returns (bool) {
        return code == COVERED || code == OPENED_ELSEWHERE || code == FAULT_TYPE_NOT_COVERED || code == LIQUID
            || code == PHYSICAL_DAMAGE || code == PRE_EXISTING;
    }
}

/// The TapeOut processor interface this contract uses. It is called directly on the address stored in the pass,
/// never through the factory, because the factory has been upgraded without notice.
interface ITapeOutProcessor {
    function eval(uint256 circuitId, bytes calldata input) external view returns (bytes memory);
    function circuitInfo(uint256 circuitId)
        external
        view
        returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount);
}

/// GadgetPass: a used-gadget warranty with a locked rule, a stablecoin deposit and an on-chain ruling.
///
/// Decision (design v2): this contract computes the days since the warranty started from block time and fixes
/// eligibility when the claim is filed. If the claim is in time, a repairer's finding is turned into one byte and
/// the taped-out NAND circuit rules on the exclusions. There is no owner, no admin and no upgrade path. Nothing
/// can edit a pass, change a ruling or move a deposit except the rules below.
///
/// Privacy: only addresses, hashes and small numbers are stored. Names, phone numbers and serial numbers never
/// appear. The serial is a commitment made with a per-device random secret that stays off-chain.
contract GadgetPass is ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ------------------------------------------------------------------ types

    enum PassState {
        None,
        Pending,
        Active,
        ClaimOpen,
        Closed
    }

    enum ClaimState {
        None,
        Filed,
        Covered,
        NotCovered,
        Repaired,
        PaidOut,
        Unassessed
    }

    struct Pass {
        address shop;
        address owner; // zero until the buyer accepts
        address designatedBuyer; // zero means any address may accept
        address pendingOwner; // open resale offer, zero if none
        address primaryRepairer;
        address backupRepairer;
        address processor; // TapeOut processor holding the warranty circuit
        uint256 circuitId;
        bytes32 termsHash;
        bytes32 serialCommitment;
        bytes32 conditionHash;
        uint128 deposit;
        uint64 startedAt; // set when acceptance and deposit are both on-chain
        uint32 responsePeriod;
        uint32 repairPeriod;
        uint32 claimCount;
        uint16 warrantyDays;
        uint8 category; // 0 phone, 1 laptop, 2 tablet
        PassState state;
        bool accepted;
        bool funded;
    }

    struct Claim {
        ClaimState state;
        bool eligible; // fixed at filing
        uint8 daysAtFiling; // capped at 255
        uint8 claimedFault; // 0..7
        uint8 findingFault; // 0..7, set by the repairer
        uint8 reasonCode; // see ReasonCodes
        address assessor;
        uint64 filedAt;
        uint64 findingAt;
        uint64 repairDeadline;
        bytes32 descriptionHash;
        bytes32 photosHash;
        bytes32 findingHash;
    }

    struct CreateParams {
        address designatedBuyer;
        address primaryRepairer;
        address backupRepairer;
        address processor;
        uint256 circuitId;
        bytes32 serialCommitment;
        bytes32 conditionHash;
        uint128 deposit;
        uint32 responsePeriod;
        uint32 repairPeriod;
        uint16 warrantyDays;
        uint8 category;
    }

    struct Finding {
        uint8 faultType; // 0..7, 7 is "other"
        bool liquidDamage;
        bool newPhysicalDamage;
        bool openedElsewhere;
        bool faultListedAtSale;
    }

    // -------------------------------------------------------------- constants

    uint256 public constant MIN_PERIOD = 1 days;
    uint256 public constant MAX_PERIOD = 30 days;
    /// Time after the coverage window closes before an unclaimed deposit goes back to the shop.
    uint256 public constant GRACE = 30 days;
    /// A warranty of N days covers claims filed on day 0..N. The circuit never sees days, and day 255 is always expired.
    uint16 public constant MAX_WARRANTY_DAYS = 254;
    uint256 public constant EVAL_GAS = 3_000_000;

    // ---------------------------------------------------------------- storage

    IERC20 public immutable token;
    uint256 public passCount;

    mapping(uint256 => Pass) private _passes;
    mapping(uint256 => mapping(uint256 => Claim)) private _claims; // passId => claim number (1-based)

    // ----------------------------------------------------------------- events
    // The shop score and the public record are built from these events alone.

    event PassCreated(
        uint256 indexed passId,
        address indexed shop,
        uint8 category,
        address processor,
        uint256 circuitId,
        bytes32 termsHash,
        bytes32 serialCommitment,
        bytes32 conditionHash,
        uint128 deposit,
        uint16 warrantyDays
    );
    event PassAccepted(uint256 indexed passId, address indexed owner);
    event PassFunded(uint256 indexed passId, address indexed shop, uint128 amount);
    /// Counts as "gadget sold" in the shop score.
    event PassActivated(uint256 indexed passId, address indexed shop, address indexed owner, uint64 startedAt);
    event PassCancelled(uint256 indexed passId, address indexed shop, uint128 refunded);
    event ClaimFiled(
        uint256 indexed passId,
        uint256 indexed claimNo,
        address indexed shop,
        address owner,
        uint8 claimedFault,
        uint8 daysAtFiling,
        bool eligible,
        bytes32 descriptionHash,
        bytes32 photosHash
    );
    /// The circuit's ruling, or the contract's own "expired" ruling at filing.
    event ClaimRuled(
        uint256 indexed passId,
        uint256 indexed claimNo,
        address indexed shop,
        bool covered,
        uint8 reasonCode,
        address assessor,
        bytes32 findingHash
    );
    event RepairConfirmed(uint256 indexed passId, uint256 indexed claimNo, address indexed shop, address by, bool byOwner);
    event ClaimPaidOut(uint256 indexed passId, uint256 indexed claimNo, address indexed shop, address to, uint128 amount);
    event ClaimUnassessed(uint256 indexed passId, uint256 indexed claimNo, address indexed shop);
    event TransferOffered(uint256 indexed passId, address indexed from, address indexed to);
    event TransferAccepted(uint256 indexed passId, address indexed from, address indexed to);
    event DepositWithdrawn(uint256 indexed passId, address indexed shop, uint128 amount);

    // ----------------------------------------------------------------- errors

    error ZeroAddress();
    error BadParameter();
    error BadCircuit();
    error BadCircuitOutput();
    error NotShop();
    error NotOwner();
    error NotRepairer();
    error NotDesignatedBuyer();
    error RoleConflict();
    error WrongState();
    error TooEarly();
    error TooLate();
    error WindowClosed();
    error NotYourTurn();
    error NoOffer();

    // -------------------------------------------------------------- lifecycle

    constructor(IERC20 token_) {
        if (address(token_) == address(0)) revert ZeroAddress();
        token = token_;
    }

    /// Shop creates a pass. Terms are fixed from here on.
    function createPass(CreateParams calldata p) external returns (uint256 passId) {
        if (p.primaryRepairer == address(0) || p.backupRepairer == address(0) || p.processor == address(0)) {
            revert ZeroAddress();
        }
        if (
            p.primaryRepairer == p.backupRepairer || p.primaryRepairer == msg.sender || p.backupRepairer == msg.sender
                || p.designatedBuyer == msg.sender || p.designatedBuyer == p.primaryRepairer
                || p.designatedBuyer == p.backupRepairer
        ) revert RoleConflict();
        if (
            p.deposit == 0 || p.category > 2 || p.warrantyDays == 0 || p.warrantyDays > MAX_WARRANTY_DAYS
                || p.responsePeriod < MIN_PERIOD || p.responsePeriod > MAX_PERIOD || p.repairPeriod < MIN_PERIOD
                || p.repairPeriod > MAX_PERIOD
        ) revert BadParameter();
        _checkCircuit(p.processor, p.circuitId);

        passId = ++passCount;
        Pass storage s = _passes[passId];
        s.shop = msg.sender;
        s.designatedBuyer = p.designatedBuyer;
        s.primaryRepairer = p.primaryRepairer;
        s.backupRepairer = p.backupRepairer;
        s.processor = p.processor;
        s.circuitId = p.circuitId;
        s.serialCommitment = p.serialCommitment;
        s.conditionHash = p.conditionHash;
        s.deposit = p.deposit;
        s.responsePeriod = p.responsePeriod;
        s.repairPeriod = p.repairPeriod;
        s.warrantyDays = p.warrantyDays;
        s.category = p.category;
        s.state = PassState.Pending;
        s.termsHash = keccak256(abi.encode(block.chainid, address(this), passId, msg.sender, p));
        emit PassCreated(
            passId,
            msg.sender,
            p.category,
            p.processor,
            p.circuitId,
            s.termsHash,
            p.serialCommitment,
            p.conditionHash,
            p.deposit,
            p.warrantyDays
        );
    }

    /// Buyer accepts the terms. The warranty starts when this and the deposit are both on-chain.
    function accept(uint256 passId) external {
        Pass storage s = _pass(passId);
        if (s.state != PassState.Pending || s.accepted) revert WrongState();
        if (s.designatedBuyer != address(0) && s.designatedBuyer != msg.sender) revert NotDesignatedBuyer();
        if (msg.sender == s.shop || msg.sender == s.primaryRepairer || msg.sender == s.backupRepairer) {
            revert RoleConflict();
        }
        s.accepted = true;
        s.owner = msg.sender;
        emit PassAccepted(passId, msg.sender);
        _activateIfReady(passId, s);
    }

    /// Shop locks the deposit (needs a prior token approval).
    function fund(uint256 passId) external nonReentrant {
        Pass storage s = _pass(passId);
        if (msg.sender != s.shop) revert NotShop();
        if (s.state != PassState.Pending || s.funded) revert WrongState();
        s.funded = true;
        emit PassFunded(passId, msg.sender, s.deposit);
        token.safeTransferFrom(msg.sender, address(this), s.deposit);
        _activateIfReady(passId, s);
    }

    /// Shop backs out of a pass that is not active yet and gets its own deposit back.
    function cancelPending(uint256 passId) external nonReentrant {
        Pass storage s = _pass(passId);
        if (msg.sender != s.shop) revert NotShop();
        if (s.state != PassState.Pending) revert WrongState();
        s.state = PassState.Closed;
        uint128 refund = s.funded ? s.deposit : 0;
        emit PassCancelled(passId, msg.sender, refund);
        if (refund != 0) token.safeTransfer(s.shop, refund);
    }

    // ----------------------------------------------------------------- claims

    /// Owner files a claim. Eligibility is fixed here, by block time, not when the repairer looks at it.
    function fileClaim(uint256 passId, uint8 faultType, bytes32 descriptionHash, bytes32 photosHash)
        external
        returns (uint256 claimNo)
    {
        Pass storage s = _pass(passId);
        if (msg.sender != s.owner) revert NotOwner();
        if (s.state != PassState.Active) revert WrongState();
        if (faultType > 7) revert BadParameter();

        uint256 d = (block.timestamp - s.startedAt) / 1 days;
        if (d > 255) d = 255;
        bool eligible = d <= s.warrantyDays;

        if (s.pendingOwner != address(0)) {
            s.pendingOwner = address(0); // a resale offer does not survive a claim
        }
        claimNo = ++s.claimCount;
        Claim storage c = _claims[passId][claimNo];
        c.filedAt = uint64(block.timestamp);
        c.claimedFault = faultType;
        c.daysAtFiling = uint8(d);
        c.eligible = eligible;
        c.descriptionHash = descriptionHash;
        c.photosHash = photosHash;
        emit ClaimFiled(passId, claimNo, s.shop, msg.sender, faultType, uint8(d), eligible, descriptionHash, photosHash);

        if (eligible) {
            c.state = ClaimState.Filed;
            s.state = PassState.ClaimOpen;
        } else {
            // Out of time at filing: ruled by the contract, the circuit is not called, the claim never opens.
            c.state = ClaimState.NotCovered;
            c.reasonCode = ReasonCodes.EXPIRED;
            c.findingAt = uint64(block.timestamp);
            emit ClaimRuled(passId, claimNo, s.shop, false, ReasonCodes.EXPIRED, address(0), bytes32(0));
        }
    }

    /// A named repairer signs a finding; the stored circuit rules on it.
    /// The primary repairer may assess for the whole window. The backup may assess once the response period has passed.
    function submitFinding(uint256 passId, Finding calldata f, bytes32 findingHash) external {
        Pass storage s = _pass(passId);
        if (s.state != PassState.ClaimOpen) revert WrongState();
        Claim storage c = _claims[passId][s.claimCount];
        if (c.state != ClaimState.Filed) revert WrongState();
        if (f.faultType > 7) revert BadParameter();

        uint256 firstWindowEnd = uint256(c.filedAt) + s.responsePeriod;
        uint256 lastWindowEnd = uint256(c.filedAt) + 2 * uint256(s.responsePeriod);
        if (block.timestamp > lastWindowEnd) revert WindowClosed();
        if (msg.sender == s.backupRepairer) {
            if (block.timestamp <= firstWindowEnd) revert NotYourTurn();
        } else if (msg.sender != s.primaryRepairer) {
            revert NotRepairer();
        }

        (bool covered, uint8 code) = _rule(s.processor, s.circuitId, f);

        c.assessor = msg.sender;
        c.findingFault = f.faultType;
        c.findingHash = findingHash;
        c.findingAt = uint64(block.timestamp);
        c.reasonCode = code;
        if (covered) {
            c.state = ClaimState.Covered;
            c.repairDeadline = uint64(block.timestamp + s.repairPeriod);
        } else {
            c.state = ClaimState.NotCovered;
            s.state = PassState.Active;
        }
        emit ClaimRuled(passId, s.claimCount, s.shop, covered, code, msg.sender, findingHash);
    }

    /// Neither repairer assessed in time. Anyone may call this once both response windows have passed. The claim closes as
    /// Unassessed and the deposit is paid to the owner, so silence from both repairers can never leave the buyer with nothing.
    /// A finding submitted in time is the safeguard: it decides by the circuit as before. This path never calls the circuit.
    function markUnassessed(uint256 passId) external nonReentrant {
        Pass storage s = _pass(passId);
        if (s.state != PassState.ClaimOpen) revert WrongState();
        Claim storage c = _claims[passId][s.claimCount];
        if (c.state != ClaimState.Filed) revert WrongState();
        if (block.timestamp <= uint256(c.filedAt) + 2 * uint256(s.responsePeriod)) revert TooEarly();
        c.state = ClaimState.Unassessed;
        s.state = PassState.Closed;
        emit ClaimUnassessed(passId, s.claimCount, s.shop);
        emit ClaimPaidOut(passId, s.claimCount, s.shop, s.owner, s.deposit);
        token.safeTransfer(s.owner, s.deposit);
    }

    /// Owner confirms the repair, up to and including the deadline.
    function confirmRepair(uint256 passId) external {
        Pass storage s = _pass(passId);
        if (msg.sender != s.owner) revert NotOwner();
        _markRepaired(passId, s, true);
    }

    /// A named repairer attests the repair, up to and including the deadline.
    function attestRepair(uint256 passId) external {
        Pass storage s = _pass(passId);
        if (msg.sender != s.primaryRepairer && msg.sender != s.backupRepairer) revert NotRepairer();
        _markRepaired(passId, s, false);
    }

    /// Anyone may settle a covered claim once the repair deadline has passed. The deposit goes to the owner.
    function settle(uint256 passId) external nonReentrant {
        Pass storage s = _pass(passId);
        if (s.state != PassState.ClaimOpen) revert WrongState();
        Claim storage c = _claims[passId][s.claimCount];
        if (c.state != ClaimState.Covered) revert WrongState();
        if (block.timestamp <= c.repairDeadline) revert TooEarly();
        c.state = ClaimState.PaidOut;
        s.state = PassState.Closed;
        emit ClaimPaidOut(passId, s.claimCount, s.shop, s.owner, s.deposit);
        token.safeTransfer(s.owner, s.deposit);
    }

    // ----------------------------------------------------------------- resale

    /// Owner offers the pass to a new owner. Pass `address(0)` to withdraw the offer. Not possible during a claim.
    function offerTransfer(uint256 passId, address to) external {
        Pass storage s = _pass(passId);
        if (msg.sender != s.owner) revert NotOwner();
        if (s.state != PassState.Active) revert WrongState();
        if (to != address(0) && (to == s.shop || to == s.primaryRepairer || to == s.backupRepairer || to == msg.sender)) {
            revert RoleConflict();
        }
        s.pendingOwner = to;
        emit TransferOffered(passId, msg.sender, to);
    }

    /// The offered address accepts. History, remaining warranty and deposit rights move over. The warranty does not restart.
    function acceptTransfer(uint256 passId) external {
        Pass storage s = _pass(passId);
        if (s.pendingOwner == address(0) || msg.sender != s.pendingOwner) revert NoOffer();
        if (s.state != PassState.Active) revert WrongState(); // blocked while a claim is open
        address from = s.owner;
        s.owner = msg.sender;
        s.pendingOwner = address(0);
        emit TransferAccepted(passId, from, msg.sender);
    }

    // ---------------------------------------------------------------- deposit

    /// Shop takes the deposit back once the coverage window plus the grace period has ended and no claim is open.
    function withdrawDeposit(uint256 passId) external nonReentrant {
        Pass storage s = _pass(passId);
        if (msg.sender != s.shop) revert NotShop();
        if (s.state != PassState.Active) revert WrongState(); // not while a claim is open
        if (block.timestamp < coverageEnd(passId) + GRACE) revert TooEarly();
        s.state = PassState.Closed;
        emit DepositWithdrawn(passId, s.shop, s.deposit);
        token.safeTransfer(s.shop, s.deposit);
    }

    // ------------------------------------------------------------------ views

    function getPass(uint256 passId) external view returns (Pass memory) {
        return _pass(passId);
    }

    function getClaim(uint256 passId, uint256 claimNo) external view returns (Claim memory) {
        _pass(passId);
        return _claims[passId][claimNo];
    }

    /// First instant at which a claim is out of time: start + (warrantyDays + 1) days.
    function coverageEnd(uint256 passId) public view returns (uint256) {
        Pass storage s = _pass(passId);
        if (s.startedAt == 0) revert WrongState();
        return uint256(s.startedAt) + (uint256(s.warrantyDays) + 1) * 1 days;
    }

    /// The circuit input byte for a finding: fault | liquid<<3 | physical<<4 | opened<<5 | listedAtSale<<6.
    function encodeFinding(Finding memory f) public pure returns (bytes1) {
        return bytes1(
            uint8(
                f.faultType | (f.liquidDamage ? 8 : 0) | (f.newPhysicalDamage ? 16 : 0) | (f.openedElsewhere ? 32 : 0)
                    | (f.faultListedAtSale ? 64 : 0)
            )
        );
    }

    // -------------------------------------------------------------- internals

    function _pass(uint256 passId) private view returns (Pass storage s) {
        s = _passes[passId];
        if (s.state == PassState.None) revert WrongState();
    }

    function _activateIfReady(uint256 passId, Pass storage s) private {
        if (s.accepted && s.funded) {
            s.state = PassState.Active;
            s.startedAt = uint64(block.timestamp);
            emit PassActivated(passId, s.shop, s.owner, s.startedAt);
        }
    }

    function _markRepaired(uint256 passId, Pass storage s, bool byOwner) private {
        if (s.state != PassState.ClaimOpen) revert WrongState();
        Claim storage c = _claims[passId][s.claimCount];
        if (c.state != ClaimState.Covered) revert WrongState();
        if (block.timestamp > c.repairDeadline) revert TooLate();
        c.state = ClaimState.Repaired;
        s.state = PassState.Active;
        emit RepairConfirmed(passId, s.claimCount, s.shop, msg.sender, byOwner);
    }

    /// The processor is read-only here (staticcall), so a hostile processor cannot reenter or change state.
    function _checkCircuit(address processor, uint256 circuitId) private view {
        if (processor.code.length == 0) revert BadCircuit();
        (bool ok, bytes memory ret) = processor.staticcall{gas: EVAL_GAS}(
            abi.encodeCall(ITapeOutProcessor.circuitInfo, (circuitId))
        );
        if (!ok || ret.length < 128) revert BadCircuit();
        (uint32 nIn, uint32 nOut, uint32 nState,) = abi.decode(ret, (uint32, uint32, uint32, uint32));
        if (nIn != 7 || nOut != 4 || nState != 0) revert BadCircuit();
    }

    function _rule(address processor, uint256 circuitId, Finding calldata f)
        private
        view
        returns (bool covered, uint8 code)
    {
        bytes memory input = abi.encodePacked(encodeFinding(f));
        (bool ok, bytes memory ret) =
            processor.staticcall{gas: EVAL_GAS}(abi.encodeCall(ITapeOutProcessor.eval, (circuitId, input)));
        if (!ok) revert BadCircuitOutput();
        bytes memory out = abi.decode(ret, (bytes));
        if (out.length < 1) revert BadCircuitOutput();
        uint8 b = uint8(out[0]);
        if (b > 15) revert BadCircuitOutput();
        covered = (b & 1) == 1;
        code = b >> 1;
        // The circuit must be self-consistent: covered exactly when the code is 0, and only known codes.
        if (covered != (code == ReasonCodes.COVERED) || !ReasonCodes.isCircuitCode(code)) revert BadCircuitOutput();
    }
}

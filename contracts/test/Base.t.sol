// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {GadgetPass} from "../src/GadgetPass.sol";

/// Shared setup: actors, a helper to build passes, and the circuit fixture
/// (netlist and 128-row truth table written from the TypeScript reference).
abstract contract Base is Test {
    GadgetPass internal gp;
    IERC20 internal usdc;

    address internal shop = makeAddr("shop");
    address internal buyer = makeAddr("buyer");
    address internal buyer2 = makeAddr("buyer2");
    address internal primary = makeAddr("primaryRepairer");
    address internal backup = makeAddr("backupRepairer");
    address internal stranger = makeAddr("stranger");

    uint128 internal constant DEPOSIT = 50e6; // 50 USDC
    uint32 internal constant RESP = 3 days;
    uint32 internal constant REPAIR = 7 days;
    uint16 internal constant DAYS = 90;
    uint256 internal constant GRACE = 30 days;

    function _params(address processor, uint256 circuitId) internal view returns (GadgetPass.CreateParams memory p) {
        p = GadgetPass.CreateParams({
            designatedBuyer: address(0),
            primaryRepairer: primary,
            backupRepairer: backup,
            processor: processor,
            circuitId: circuitId,
            serialCommitment: keccak256("serial+secret"),
            conditionHash: keccak256("condition checklist, notes, photo hashes"),
            deposit: DEPOSIT,
            responsePeriod: RESP,
            repairPeriod: REPAIR,
            warrantyDays: DAYS,
            category: 0
        });
    }

    /// Gives the shop the deposit amount (mint on a mock, deal on a fork).
    function _fundShop(address who, uint256 amount) internal virtual;

    /// Creates, accepts and funds a pass. The warranty starts at the current block time.
    function _activePass(address processor, uint256 circuitId) internal returns (uint256 id) {
        id = _activePassWith(_params(processor, circuitId));
    }

    function _activePassWith(GadgetPass.CreateParams memory p) internal returns (uint256 id) {
        vm.prank(shop);
        id = gp.createPass(p);
        vm.prank(buyer);
        gp.accept(id);
        _fundShop(shop, p.deposit);
        vm.startPrank(shop);
        usdc.approve(address(gp), p.deposit);
        gp.fund(id);
        vm.stopPrank();
    }

    function _finding(uint8 fault, bool liquid, bool physical, bool opened, bool listed)
        internal
        pure
        returns (GadgetPass.Finding memory)
    {
        return GadgetPass.Finding(fault, liquid, physical, opened, listed);
    }

    function _cleanFinding() internal pure returns (GadgetPass.Finding memory) {
        return _finding(0, false, false, false, false); // screen fault, no exclusions
    }

    function _fixtureNetlist() internal view returns (bytes memory) {
        return vm.parseJsonBytes(vm.readFile("test/fixtures/v2-circuit.json"), ".netlist");
    }

    function _fixtureExpected() internal view returns (uint256[] memory) {
        return vm.parseJsonUintArray(vm.readFile("test/fixtures/v2-circuit.json"), ".expected");
    }
}

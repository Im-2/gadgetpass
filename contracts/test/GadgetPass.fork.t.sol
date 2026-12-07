// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base} from "./Base.t.sol";
import {GadgetPass, ITapeOutProcessor} from "../src/GadgetPass.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

interface IProcessorNetlist {
    function netlist(uint256 id) external view returns (bytes memory);
}

/// Fork test against X Layer mainnet. Nothing is sent: it runs on a local fork.
/// It uses the real taped-out circuit (#26 on processor #180) and Circle's native USDC.
///   forge test --match-contract Fork
/// RPC: XLAYER_RPC_URL if set, otherwise https://rpc.xlayer.tech
contract GadgetPassForkTest is Base {
    // Addresses are recorded in docs/tapeout-notes.md with their sources.
    address internal constant PROCESSOR_180 = 0x7335a50819d44402e3D5E00239bBB80A13E7308F;
    uint256 internal constant CIRCUIT_26 = 26;
    address internal constant USDC_XLAYER = 0xB6CEceAB302E2E4948951eE7843FC24E92933061; // Circle native USDC

    function setUp() public {
        string memory rpc = vm.envOr("XLAYER_RPC_URL", string("https://rpc.xlayer.tech"));
        vm.createSelectFork(rpc);
        require(block.chainid == 196, "not X Layer");
        usdc = IERC20(USDC_XLAYER);
        gp = new GadgetPass(usdc);
    }

    function _fundShop(address who, uint256 amount) internal override {
        deal(USDC_XLAYER, who, amount);
    }

    function test_fork_realCircuitMatchesFixtureForAll128Inputs() public view {
        uint256[] memory expected = _fixtureExpected();
        for (uint256 i = 0; i < 128; i++) {
            bytes memory out = ITapeOutProcessor(PROCESSOR_180).eval(CIRCUIT_26, abi.encodePacked(uint8(i)));
            assertEq(uint8(out[0]), uint8(expected[i]), "on-chain eval differs from reference");
        }
    }

    function test_fork_circuitOnChainIsTheNetlistWeTapedOut() public view {
        assertEq(IProcessorNetlist(PROCESSOR_180).netlist(CIRCUIT_26), _fixtureNetlist());
        (uint32 nIn, uint32 nOut, uint32 nState, uint32 gates) = ITapeOutProcessor(PROCESSOR_180).circuitInfo(CIRCUIT_26);
        assertEq(nIn, 7);
        assertEq(nOut, 4);
        assertEq(nState, 0);
        assertEq(gates, 18);
    }

    function test_fork_usdcIsCirclesNativeToken() public view {
        assertEq(IERC20Meta(USDC_XLAYER).decimals(), 6);
        assertEq(keccak256(bytes(IERC20Meta(USDC_XLAYER).symbol())), keccak256("USDC"));
    }

    /// Every input through the contract, real circuit, real USDC.
    function test_fork_allInputsThroughContract() public {
        uint256[] memory expected = _fixtureExpected();
        for (uint256 i = 0; i < 128; i++) {
            uint256 id = _activePass(PROCESSOR_180, CIRCUIT_26);
            vm.prank(buyer);
            gp.fileClaim(id, uint8(i & 7), 0, 0);
            vm.prank(primary);
            gp.submitFinding(id, _finding(uint8(i & 7), i & 8 != 0, i & 16 != 0, i & 32 != 0, i & 64 != 0), 0);
            GadgetPass.Claim memory c = gp.getClaim(id, 1);
            assertEq(c.reasonCode, expected[i] >> 1, "reason code");
            assertEq(c.reasonCode == 0, (expected[i] & 1) == 1);
        }
    }

    /// Full life of a pass with the real USDC: covered, not repaired, paid out to the owner.
    function test_fork_coveredClaimPaidOutInRealUsdc() public {
        uint256 id = _activePass(PROCESSOR_180, CIRCUIT_26);
        assertEq(usdc.balanceOf(address(gp)), DEPOSIT);
        vm.warp(block.timestamp + 12 days);
        vm.prank(buyer);
        gp.fileClaim(id, 0, keccak256("desc"), keccak256("photos"));
        vm.prank(primary);
        uint256 g0 = gasleft();
        gp.submitFinding(id, _cleanFinding(), keccak256("finding"));
        emit log_named_uint("gas for submitFinding incl. eval on the real circuit", g0 - gasleft());
        assertEq(uint8(gp.getClaim(id, 1).state), uint8(GadgetPass.ClaimState.Covered));
        vm.warp(block.timestamp + REPAIR + 1);
        gp.settle(id);
        assertEq(usdc.balanceOf(buyer), DEPOSIT);
        assertEq(usdc.balanceOf(address(gp)), 0);
    }

    function test_fork_notCoveredThenShopGetsDepositBack() public {
        uint256 id = _activePass(PROCESSOR_180, CIRCUIT_26);
        vm.prank(buyer);
        gp.fileClaim(id, 0, 0, 0);
        vm.prank(primary);
        gp.submitFinding(id, _finding(0, true, false, false, false), 0); // liquid damage
        assertEq(gp.getClaim(id, 1).reasonCode, 3);
        vm.warp(gp.coverageEnd(id) + GRACE);
        vm.prank(shop);
        gp.withdrawDeposit(id);
        assertEq(usdc.balanceOf(shop), DEPOSIT);
    }

    function test_fork_noResponsePaysTheBuyerInRealUsdc() public {
        uint256 id = _activePass(PROCESSOR_180, CIRCUIT_26);
        vm.prank(buyer);
        gp.fileClaim(id, 0, 0, 0);
        vm.warp(block.timestamp + 2 * RESP + 1);
        gp.markUnassessed(id);
        assertEq(usdc.balanceOf(buyer), DEPOSIT);
        assertEq(usdc.balanceOf(shop), 0);
        assertEq(usdc.balanceOf(address(gp)), 0);
        assertEq(uint8(gp.getPass(id).state), uint8(GadgetPass.PassState.Closed));
    }

    function test_fork_timelyNotCoveredRulingBlocksTheNoResponsePayout() public {
        uint256 id = _activePass(PROCESSOR_180, CIRCUIT_26);
        vm.prank(buyer);
        gp.fileClaim(id, 0, 0, 0);
        vm.warp(block.timestamp + 2 * RESP);
        vm.prank(primary);
        gp.submitFinding(id, _finding(0, true, false, false, false), 0); // liquid damage, ruled by the real circuit
        assertEq(gp.getClaim(id, 1).reasonCode, 3);
        vm.warp(block.timestamp + 2 * RESP + 1);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.markUnassessed(id);
        assertEq(usdc.balanceOf(buyer), 0);
        assertEq(usdc.balanceOf(address(gp)), DEPOSIT);
    }

    function test_fork_expiredAtFilingNeverCallsCircuit() public {
        uint256 id = _activePass(PROCESSOR_180, CIRCUIT_26);
        vm.warp(gp.coverageEnd(id));
        vm.prank(buyer);
        gp.fileClaim(id, 0, 0, 0);
        assertEq(gp.getClaim(id, 1).reasonCode, 4);
    }

    function test_fork_createRejectsAnAddressThatIsNotAProcessor() public {
        vm.prank(shop);
        vm.expectRevert(GadgetPass.BadCircuit.selector);
        gp.createPass(_params(USDC_XLAYER, CIRCUIT_26)); // a contract, but not a processor
        vm.prank(shop);
        vm.expectRevert(GadgetPass.BadCircuit.selector);
        gp.createPass(_params(PROCESSOR_180, 5)); // circuit #5 is not a 7-in / 4-out circuit
    }
}

interface IERC20Meta {
    function decimals() external view returns (uint8);
    function symbol() external view returns (string memory);
}

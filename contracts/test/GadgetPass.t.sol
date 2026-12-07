// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base} from "./Base.t.sol";
import {GadgetPass, ReasonCodes} from "../src/GadgetPass.sol";
import {MockProcessor, RogueProcessor} from "./mocks/MockProcessor.sol";
import {MockUSDC, ReentrantToken, FalseReturnToken} from "./mocks/MockTokens.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract GadgetPassTest is Base {
    MockProcessor internal proc;
    MockUSDC internal token;
    uint256 internal constant CIRCUIT = 26;

    function setUp() public {
        vm.warp(1_800_000_000);
        token = new MockUSDC();
        usdc = IERC20(address(token));
        gp = new GadgetPass(usdc);
        proc = new MockProcessor();
        proc.setCircuit(CIRCUIT, _fixtureNetlist(), 7, 4);
    }

    function _fundShop(address who, uint256 amount) internal override {
        token.mint(who, amount);
    }

    function _pass() internal returns (uint256) {
        return _activePass(address(proc), CIRCUIT);
    }

    /// Pass with a filed claim that is awaiting a finding (filed on day 10).
    function _filed() internal returns (uint256 id) {
        id = _pass();
        vm.warp(block.timestamp + 10 days);
        vm.prank(buyer);
        gp.fileClaim(id, 0, keccak256("desc"), keccak256("photos"));
    }

    /// Pass with a covered claim awaiting repair.
    function _covered() internal returns (uint256 id) {
        id = _filed();
        vm.prank(primary);
        gp.submitFinding(id, _cleanFinding(), keccak256("report"));
    }

    // ================================================================ reason codes

    function test_reasonCodesMatchSharedTable() public view {
        string memory json = vm.readFile("../circuit/reason-codes-v2.json");
        assertEq(vm.parseJsonUint(json, ".codes.covered"), ReasonCodes.COVERED);
        assertEq(vm.parseJsonUint(json, ".codes.openedElsewhere"), ReasonCodes.OPENED_ELSEWHERE);
        assertEq(vm.parseJsonUint(json, ".codes.faultTypeNotCovered"), ReasonCodes.FAULT_TYPE_NOT_COVERED);
        assertEq(vm.parseJsonUint(json, ".codes.liquid"), ReasonCodes.LIQUID);
        assertEq(vm.parseJsonUint(json, ".codes.expired"), ReasonCodes.EXPIRED);
        assertEq(vm.parseJsonUint(json, ".codes.physicalDamage"), ReasonCodes.PHYSICAL_DAMAGE);
        assertEq(vm.parseJsonUint(json, ".codes.preExisting"), ReasonCodes.PRE_EXISTING);
    }

    // ============================================================ circuit + contract

    /// All 128 circuit inputs, driven through the contract as real filings and findings.
    function test_allInputsRuledAsReference() public {
        uint256[] memory expected = _fixtureExpected();
        assertEq(expected.length, 128);
        for (uint256 i = 0; i < 128; i++) {
            uint256 id = _pass();
            vm.prank(buyer);
            gp.fileClaim(id, uint8(i & 7), 0, 0);
            vm.prank(primary);
            gp.submitFinding(id, _finding(uint8(i & 7), i & 8 != 0, i & 16 != 0, i & 32 != 0, i & 64 != 0), 0);
            GadgetPass.Claim memory c = gp.getClaim(id, 1);
            assertEq(c.reasonCode, expected[i] >> 1, "code");
            bool covered = (expected[i] & 1) == 1;
            assertEq(
                uint8(c.state), covered ? uint8(GadgetPass.ClaimState.Covered) : uint8(GadgetPass.ClaimState.NotCovered)
            );
            assertEq(c.reasonCode == 0, covered);
        }
    }

    function test_encodeFindingBitLayout() public view {
        assertEq(uint8(gp.encodeFinding(_finding(5, true, false, false, false))), 5 | 8);
        assertEq(uint8(gp.encodeFinding(_finding(1, false, true, false, false))), 1 | 16);
        assertEq(uint8(gp.encodeFinding(_finding(2, false, false, true, false))), 2 | 32);
        assertEq(uint8(gp.encodeFinding(_finding(7, true, true, true, true))), 127);
    }

    // ===================================================================== create

    function test_create_storesTermsAndEmits() public {
        vm.expectEmit(true, true, false, false);
        emit GadgetPass.PassCreated(1, shop, 0, address(proc), CIRCUIT, 0, 0, 0, 0, 0);
        vm.prank(shop);
        uint256 id = gp.createPass(_params(address(proc), CIRCUIT));
        GadgetPass.Pass memory s = gp.getPass(id);
        assertEq(s.shop, shop);
        assertEq(s.processor, address(proc));
        assertEq(s.circuitId, CIRCUIT);
        assertEq(uint8(s.state), uint8(GadgetPass.PassState.Pending));
        assertEq(s.startedAt, 0);
        assertEq(s.owner, address(0));
        assertTrue(s.termsHash != 0);
        assertEq(gp.passCount(), 1);
    }

    function test_create_rejectsBadParameters() public {
        GadgetPass.CreateParams memory p;
        vm.startPrank(shop);

        p = _params(address(proc), CIRCUIT);
        p.deposit = 0;
        vm.expectRevert(GadgetPass.BadParameter.selector);
        gp.createPass(p);

        p = _params(address(proc), CIRCUIT);
        p.warrantyDays = 0;
        vm.expectRevert(GadgetPass.BadParameter.selector);
        gp.createPass(p);

        p = _params(address(proc), CIRCUIT);
        p.warrantyDays = 255;
        vm.expectRevert(GadgetPass.BadParameter.selector);
        gp.createPass(p);

        p = _params(address(proc), CIRCUIT);
        p.warrantyDays = 254; // the maximum is allowed
        gp.createPass(p);

        p = _params(address(proc), CIRCUIT);
        p.category = 3;
        vm.expectRevert(GadgetPass.BadParameter.selector);
        gp.createPass(p);

        p = _params(address(proc), CIRCUIT);
        p.responsePeriod = uint32(1 days - 1);
        vm.expectRevert(GadgetPass.BadParameter.selector);
        gp.createPass(p);

        p = _params(address(proc), CIRCUIT);
        p.responsePeriod = uint32(30 days + 1);
        vm.expectRevert(GadgetPass.BadParameter.selector);
        gp.createPass(p);

        p = _params(address(proc), CIRCUIT);
        p.repairPeriod = uint32(1 days - 1);
        vm.expectRevert(GadgetPass.BadParameter.selector);
        gp.createPass(p);

        p = _params(address(proc), CIRCUIT);
        p.repairPeriod = uint32(30 days + 1);
        vm.expectRevert(GadgetPass.BadParameter.selector);
        gp.createPass(p);
        vm.stopPrank();
    }

    function test_create_rejectsRoleConflictsAndZero() public {
        GadgetPass.CreateParams memory p;
        vm.startPrank(shop);

        p = _params(address(proc), CIRCUIT);
        p.primaryRepairer = address(0);
        vm.expectRevert(GadgetPass.ZeroAddress.selector);
        gp.createPass(p);

        p = _params(address(proc), CIRCUIT);
        p.backupRepairer = p.primaryRepairer;
        vm.expectRevert(GadgetPass.RoleConflict.selector);
        gp.createPass(p);

        p = _params(address(proc), CIRCUIT);
        p.primaryRepairer = shop;
        vm.expectRevert(GadgetPass.RoleConflict.selector);
        gp.createPass(p);

        p = _params(address(proc), CIRCUIT);
        p.designatedBuyer = shop;
        vm.expectRevert(GadgetPass.RoleConflict.selector);
        gp.createPass(p);

        p = _params(address(proc), CIRCUIT);
        p.designatedBuyer = backup;
        vm.expectRevert(GadgetPass.RoleConflict.selector);
        gp.createPass(p);
        vm.stopPrank();
    }

    function test_create_rejectsBadCircuit() public {
        vm.startPrank(shop);
        vm.expectRevert(GadgetPass.BadCircuit.selector); // no code at the address
        gp.createPass(_params(stranger, CIRCUIT));
        vm.expectRevert(GadgetPass.BadCircuit.selector); // unknown circuit id on a real processor
        gp.createPass(_params(address(proc), 999));
        proc.setCircuit(5, hex"00000002000003", 3, 1); // wrong shape: 3 inputs
        vm.expectRevert(GadgetPass.BadCircuit.selector);
        gp.createPass(_params(address(proc), 5));
        vm.stopPrank();
    }

    function test_constructor_rejectsZeroToken() public {
        vm.expectRevert(GadgetPass.ZeroAddress.selector);
        new GadgetPass(IERC20(address(0)));
    }

    // ================================================================ accept / fund

    function test_activation_acceptThenFund() public {
        vm.prank(shop);
        uint256 id = gp.createPass(_params(address(proc), CIRCUIT));
        vm.prank(buyer);
        gp.accept(id);
        assertEq(uint8(gp.getPass(id).state), uint8(GadgetPass.PassState.Pending));
        assertEq(gp.getPass(id).startedAt, 0, "not started on acceptance alone");

        token.mint(shop, DEPOSIT);
        vm.warp(block.timestamp + 5 days);
        vm.startPrank(shop);
        token.approve(address(gp), DEPOSIT);
        vm.expectEmit(true, true, true, true);
        emit GadgetPass.PassActivated(id, shop, buyer, uint64(block.timestamp));
        gp.fund(id);
        vm.stopPrank();

        GadgetPass.Pass memory s = gp.getPass(id);
        assertEq(uint8(s.state), uint8(GadgetPass.PassState.Active));
        assertEq(s.startedAt, block.timestamp, "starts when the second condition lands");
        assertEq(token.balanceOf(address(gp)), DEPOSIT);
    }

    function test_activation_fundThenAccept() public {
        vm.prank(shop);
        uint256 id = gp.createPass(_params(address(proc), CIRCUIT));
        token.mint(shop, DEPOSIT);
        vm.startPrank(shop);
        token.approve(address(gp), DEPOSIT);
        gp.fund(id);
        vm.stopPrank();
        assertEq(uint8(gp.getPass(id).state), uint8(GadgetPass.PassState.Pending));
        assertEq(gp.getPass(id).startedAt, 0);
        vm.warp(block.timestamp + 2 days);
        vm.prank(buyer);
        gp.accept(id);
        assertEq(uint8(gp.getPass(id).state), uint8(GadgetPass.PassState.Active));
        assertEq(gp.getPass(id).startedAt, block.timestamp);
        assertEq(gp.getPass(id).owner, buyer);
    }

    function test_accept_unauthorisedAndRepeat() public {
        vm.prank(shop);
        uint256 id = gp.createPass(_params(address(proc), CIRCUIT));
        vm.prank(shop);
        vm.expectRevert(GadgetPass.RoleConflict.selector);
        gp.accept(id);
        vm.prank(primary);
        vm.expectRevert(GadgetPass.RoleConflict.selector);
        gp.accept(id);
        vm.prank(buyer);
        gp.accept(id);
        vm.prank(stranger);
        vm.expectRevert(GadgetPass.WrongState.selector); // already accepted
        gp.accept(id);
        vm.expectRevert(GadgetPass.WrongState.selector); // unknown pass
        gp.accept(77);
    }

    function test_accept_designatedBuyerOnly() public {
        GadgetPass.CreateParams memory p = _params(address(proc), CIRCUIT);
        p.designatedBuyer = buyer;
        vm.prank(shop);
        uint256 id = gp.createPass(p);
        vm.prank(stranger);
        vm.expectRevert(GadgetPass.NotDesignatedBuyer.selector);
        gp.accept(id);
        vm.prank(buyer);
        gp.accept(id);
    }

    function test_fund_onlyShopOnceAndNeedsAllowance() public {
        vm.prank(shop);
        uint256 id = gp.createPass(_params(address(proc), CIRCUIT));
        token.mint(shop, DEPOSIT);
        vm.prank(stranger);
        vm.expectRevert(GadgetPass.NotShop.selector);
        gp.fund(id);
        vm.prank(shop);
        vm.expectRevert(); // no allowance
        gp.fund(id);
        vm.startPrank(shop);
        token.approve(address(gp), type(uint256).max);
        gp.fund(id);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.fund(id);
        vm.stopPrank();
    }

    function test_cancelPending() public {
        vm.prank(shop);
        uint256 id = gp.createPass(_params(address(proc), CIRCUIT));
        token.mint(shop, DEPOSIT);
        vm.startPrank(shop);
        token.approve(address(gp), DEPOSIT);
        gp.fund(id);
        vm.stopPrank();
        vm.prank(stranger);
        vm.expectRevert(GadgetPass.NotShop.selector);
        gp.cancelPending(id);
        vm.prank(shop);
        gp.cancelPending(id);
        assertEq(token.balanceOf(shop), DEPOSIT, "shop got its own deposit back");
        assertEq(token.balanceOf(address(gp)), 0);
        assertEq(uint8(gp.getPass(id).state), uint8(GadgetPass.PassState.Closed));
        vm.prank(buyer);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.accept(id);
        vm.prank(shop);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.cancelPending(id);
    }

    function test_cancelPending_unfundedAndNotWhenActive() public {
        vm.prank(shop);
        uint256 id = gp.createPass(_params(address(proc), CIRCUIT));
        vm.prank(shop);
        gp.cancelPending(id);
        assertEq(token.balanceOf(shop), 0);

        uint256 id2 = _pass();
        vm.prank(shop);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.cancelPending(id2);
    }

    // ===================================================================== filing

    function test_file_inTimeOpensClaimAndFixesDay() public {
        uint256 id = _pass();
        vm.warp(block.timestamp + 10 days + 5 hours);
        vm.prank(buyer);
        uint256 n = gp.fileClaim(id, 3, keccak256("d"), keccak256("p"));
        assertEq(n, 1);
        GadgetPass.Claim memory c = gp.getClaim(id, 1);
        assertEq(uint8(c.state), uint8(GadgetPass.ClaimState.Filed));
        assertEq(c.daysAtFiling, 10);
        assertTrue(c.eligible);
        assertEq(c.claimedFault, 3);
        assertEq(c.descriptionHash, keccak256("d"));
        assertEq(uint8(gp.getPass(id).state), uint8(GadgetPass.PassState.ClaimOpen));
    }

    function test_file_deadlineBoundaries() public {
        uint256 id = _pass();
        uint256 start = gp.getPass(id).startedAt;
        vm.warp(start + 91 days - 1); // last second of day 90 is still covered
        vm.prank(buyer);
        gp.fileClaim(id, 0, 0, 0);
        assertTrue(gp.getClaim(id, 1).eligible);
        assertEq(gp.getClaim(id, 1).daysAtFiling, 90);
        assertEq(gp.coverageEnd(id), start + 91 days);

        uint256 id2 = _pass(); // started at the warped time
        uint256 start2 = gp.getPass(id2).startedAt;
        vm.warp(start2 + 91 days - 1);
        vm.prank(buyer);
        gp.fileClaim(id2, 0, 0, 0);
        assertTrue(gp.getClaim(id2, 1).eligible);

        uint256 id3 = _pass();
        uint256 start3 = gp.getPass(id3).startedAt;
        vm.warp(start3 + 91 days); // first second of day 91 is not
        vm.prank(buyer);
        gp.fileClaim(id3, 0, 0, 0);
        GadgetPass.Claim memory c = gp.getClaim(id3, 1);
        assertFalse(c.eligible);
        assertEq(c.reasonCode, ReasonCodes.EXPIRED);
        assertEq(uint8(c.state), uint8(GadgetPass.ClaimState.NotCovered));
        assertEq(uint8(gp.getPass(id3).state), uint8(GadgetPass.PassState.Active), "expired claim never opens");
    }

    function test_file_day255SaturatesAndIsAlwaysExpired() public {
        GadgetPass.CreateParams memory p = _params(address(proc), CIRCUIT);
        p.warrantyDays = 254;
        uint256 id = _activePassWith(p);
        vm.warp(gp.getPass(id).startedAt + 255 days - 1);
        vm.prank(buyer);
        gp.fileClaim(id, 0, 0, 0);
        assertTrue(gp.getClaim(id, 1).eligible, "day 254 is covered for a 254-day warranty");

        uint256 id2 = _activePassWith(p);
        vm.warp(block.timestamp + 5000 days);
        vm.prank(buyer);
        gp.fileClaim(id2, 0, 0, 0);
        GadgetPass.Claim memory c = gp.getClaim(id2, 1);
        assertEq(c.daysAtFiling, 255);
        assertFalse(c.eligible);
    }

    function testFuzz_file_eligibilityMatchesReference(uint16 warrantyDays, uint32 elapsed) public {
        warrantyDays = uint16(bound(warrantyDays, 1, 254));
        GadgetPass.CreateParams memory p = _params(address(proc), CIRCUIT);
        p.warrantyDays = warrantyDays;
        uint256 id = _activePassWith(p);
        vm.warp(gp.getPass(id).startedAt + elapsed);
        vm.prank(buyer);
        gp.fileClaim(id, 0, 0, 0);
        uint256 d = elapsed / 1 days;
        if (d > 255) d = 255;
        GadgetPass.Claim memory c = gp.getClaim(id, 1);
        assertEq(c.eligible, d <= warrantyDays); // reference: expired iff days > limit
        assertEq(c.daysAtFiling, d);
    }

    function test_file_unauthorisedAndWrongState() public {
        uint256 id = _pass();
        vm.prank(stranger);
        vm.expectRevert(GadgetPass.NotOwner.selector);
        gp.fileClaim(id, 0, 0, 0);
        vm.prank(shop);
        vm.expectRevert(GadgetPass.NotOwner.selector);
        gp.fileClaim(id, 0, 0, 0);
        vm.prank(buyer);
        vm.expectRevert(GadgetPass.BadParameter.selector);
        gp.fileClaim(id, 8, 0, 0);
        vm.prank(buyer);
        gp.fileClaim(id, 0, 0, 0);
        vm.prank(buyer);
        vm.expectRevert(GadgetPass.WrongState.selector); // one claim open at a time
        gp.fileClaim(id, 0, 0, 0);
    }

    function test_file_notBeforeActivation() public {
        vm.prank(shop);
        uint256 id = gp.createPass(_params(address(proc), CIRCUIT));
        vm.prank(buyer);
        gp.accept(id);
        vm.prank(buyer);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.fileClaim(id, 0, 0, 0);
    }

    function test_file_afterNotCoveredCanFileAgain() public {
        uint256 id = _filed();
        vm.prank(primary);
        gp.submitFinding(id, _finding(0, true, false, false, false), 0); // liquid, not covered
        assertEq(uint8(gp.getPass(id).state), uint8(GadgetPass.PassState.Active));
        vm.prank(buyer);
        assertEq(gp.fileClaim(id, 1, 0, 0), 2);
    }

    // ================================================================== findings

    function test_finding_primaryCoveredSetsRepairDeadline() public {
        uint256 id = _filed();
        vm.prank(primary);
        gp.submitFinding(id, _cleanFinding(), keccak256("rep"));
        GadgetPass.Claim memory c = gp.getClaim(id, 1);
        assertEq(uint8(c.state), uint8(GadgetPass.ClaimState.Covered));
        assertEq(c.reasonCode, 0);
        assertEq(c.assessor, primary);
        assertEq(c.repairDeadline, block.timestamp + REPAIR);
        assertEq(c.findingHash, keccak256("rep"));
        assertEq(uint8(gp.getPass(id).state), uint8(GadgetPass.PassState.ClaimOpen));
    }

    function test_finding_notCoveredClosesClaim() public {
        uint256 id = _filed();
        vm.prank(primary);
        gp.submitFinding(id, _finding(0, false, false, true, false), 0);
        GadgetPass.Claim memory c = gp.getClaim(id, 1);
        assertEq(uint8(c.state), uint8(GadgetPass.ClaimState.NotCovered));
        assertEq(c.reasonCode, ReasonCodes.OPENED_ELSEWHERE);
        assertEq(uint8(gp.getPass(id).state), uint8(GadgetPass.PassState.Active));
    }

    function test_finding_unauthorisedCallers() public {
        uint256 id = _filed();
        GadgetPass.Finding memory f = _cleanFinding();
        vm.prank(stranger);
        vm.expectRevert(GadgetPass.NotRepairer.selector);
        gp.submitFinding(id, f, 0);
        vm.prank(shop);
        vm.expectRevert(GadgetPass.NotRepairer.selector);
        gp.submitFinding(id, f, 0);
        vm.prank(buyer);
        vm.expectRevert(GadgetPass.NotRepairer.selector);
        gp.submitFinding(id, f, 0);
    }

    function test_finding_backupWaitsForResponsePeriod() public {
        uint256 id = _filed();
        uint256 filedAt = gp.getClaim(id, 1).filedAt;
        vm.warp(filedAt + RESP); // boundary: still the primary's turn
        vm.prank(backup);
        vm.expectRevert(GadgetPass.NotYourTurn.selector);
        gp.submitFinding(id, _cleanFinding(), 0);
        vm.warp(filedAt + RESP + 1);
        vm.prank(backup);
        gp.submitFinding(id, _cleanFinding(), 0);
        assertEq(gp.getClaim(id, 1).assessor, backup);
    }

    function test_finding_primaryMayStillAssessInSecondWindow() public {
        uint256 id = _filed();
        vm.warp(gp.getClaim(id, 1).filedAt + 2 * RESP); // the last second
        vm.prank(primary);
        gp.submitFinding(id, _cleanFinding(), 0);
        assertEq(gp.getClaim(id, 1).assessor, primary);
    }

    function test_finding_windowClosesAfterTwoPeriods() public {
        uint256 id = _filed();
        vm.warp(gp.getClaim(id, 1).filedAt + 2 * RESP + 1);
        vm.prank(primary);
        vm.expectRevert(GadgetPass.WindowClosed.selector);
        gp.submitFinding(id, _cleanFinding(), 0);
        vm.prank(backup);
        vm.expectRevert(GadgetPass.WindowClosed.selector);
        gp.submitFinding(id, _cleanFinding(), 0);
    }

    function test_finding_onlyOnceAndWrongState() public {
        uint256 id = _filed();
        vm.prank(primary);
        gp.submitFinding(id, _cleanFinding(), 0);
        vm.prank(primary);
        vm.expectRevert(GadgetPass.WrongState.selector); // pass is ClaimOpen but the claim is Covered
        gp.submitFinding(id, _cleanFinding(), 0);
        vm.prank(backup);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.submitFinding(id, _cleanFinding(), 0);

        uint256 id2 = _pass(); // no claim at all
        vm.prank(primary);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.submitFinding(id2, _cleanFinding(), 0);
    }

    function test_finding_badFaultType() public {
        uint256 id = _filed();
        GadgetPass.Finding memory f = _cleanFinding();
        f.faultType = 8;
        vm.prank(primary);
        vm.expectRevert(GadgetPass.BadParameter.selector);
        gp.submitFinding(id, f, 0);
    }

    function test_finding_eligibilityNotRecomputedAtAssessment() public {
        // Filed on day 0 of a 1-day warranty; assessed after the coverage window ended. Filing time decides.
        GadgetPass.CreateParams memory p = _params(address(proc), CIRCUIT);
        p.warrantyDays = 1;
        uint256 id = _activePassWith(p);
        vm.prank(buyer);
        gp.fileClaim(id, 0, 0, 0);
        vm.warp(block.timestamp + 2 days + 1); // past coverage end, inside the 3-day response window
        vm.prank(primary);
        gp.submitFinding(id, _cleanFinding(), 0);
        assertEq(uint8(gp.getClaim(id, 1).state), uint8(GadgetPass.ClaimState.Covered));
    }

    // ============================================================== unassessed

    function test_unassessed_boundaryAndAnyone() public {
        uint256 id = _filed();
        uint256 filedAt = gp.getClaim(id, 1).filedAt;
        vm.warp(filedAt + 2 * RESP);
        vm.prank(stranger);
        vm.expectRevert(GadgetPass.TooEarly.selector);
        gp.markUnassessed(id);
        vm.warp(filedAt + 2 * RESP + 1);
        vm.prank(stranger);
        gp.markUnassessed(id);
        assertEq(uint8(gp.getClaim(id, 1).state), uint8(GadgetPass.ClaimState.Unassessed));
        assertEq(uint8(gp.getPass(id).state), uint8(GadgetPass.PassState.Closed));
        vm.expectRevert(GadgetPass.WrongState.selector); // not twice
        gp.markUnassessed(id);
    }

    function test_unassessed_notWhenAssessedOrNoClaim() public {
        uint256 id = _covered();
        vm.warp(block.timestamp + 100 days);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.markUnassessed(id);
        uint256 id2 = _pass();
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.markUnassessed(id2);
    }

    function test_unassessed_paysTheOwnerAndClosesThePass() public {
        uint256 id = _filed();
        uint256 filedAt = gp.getClaim(id, 1).filedAt;
        uint256 owner0 = token.balanceOf(buyer);
        uint256 shop0 = token.balanceOf(shop);
        vm.warp(filedAt + 2 * RESP + 1);
        vm.expectEmit(true, true, true, true);
        emit GadgetPass.ClaimUnassessed(id, 1, shop);
        vm.expectEmit(true, true, true, true);
        emit GadgetPass.ClaimPaidOut(id, 1, shop, buyer, uint128(DEPOSIT));
        vm.prank(stranger);
        gp.markUnassessed(id);
        assertEq(token.balanceOf(buyer), owner0 + DEPOSIT, "owner paid");
        assertEq(token.balanceOf(shop), shop0, "shop gets nothing");
        assertEq(token.balanceOf(address(gp)), 0, "nothing left in the contract");
        assertEq(uint8(gp.getPass(id).state), uint8(GadgetPass.PassState.Closed));
        // closed means closed: no second payout, no withdrawal, no new claim, no resale
        vm.prank(shop);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.withdrawDeposit(id);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.settle(id);
        vm.prank(buyer);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.fileClaim(id, 0, 0, 0);
        vm.prank(buyer);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.offerTransfer(id, stranger);
    }

    function test_unassessed_aTimelyFindingStillDecides() public {
        // a repairer who answers inside the windows blocks the no-response payout, whatever the ruling
        uint256 id = _filed();
        uint256 filedAt = gp.getClaim(id, 1).filedAt;
        GadgetPass.Finding memory f = _cleanFinding();
        f.liquidDamage = true; // Not covered
        vm.warp(filedAt + 2 * RESP); // the last moment the windows are open
        vm.prank(primary);
        gp.submitFinding(id, f, 0);
        vm.warp(filedAt + 2 * RESP + 1);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.markUnassessed(id);
        assertEq(token.balanceOf(address(gp)), DEPOSIT, "deposit still set aside");
        assertEq(uint8(gp.getPass(id).state), uint8(GadgetPass.PassState.Active));
    }

    function test_unassessed_lateFindingCannotUndoIt() public {
        uint256 id = _filed();
        uint256 filedAt = gp.getClaim(id, 1).filedAt;
        vm.warp(filedAt + 2 * RESP + 1);
        vm.prank(primary);
        vm.expectRevert(GadgetPass.WindowClosed.selector);
        gp.submitFinding(id, _cleanFinding(), 0);
        gp.markUnassessed(id);
        vm.prank(primary);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.submitFinding(id, _cleanFinding(), 0);
    }

    // ============================================================ repair + settle

    function test_repair_ownerConfirms() public {
        uint256 id = _covered();
        vm.prank(buyer);
        gp.confirmRepair(id);
        assertEq(uint8(gp.getClaim(id, 1).state), uint8(GadgetPass.ClaimState.Repaired));
        assertEq(uint8(gp.getPass(id).state), uint8(GadgetPass.PassState.Active));
        assertEq(token.balanceOf(address(gp)), DEPOSIT, "deposit stays");
    }

    function test_repair_repairerAttests_bothNamed() public {
        uint256 id = _covered();
        vm.prank(backup);
        gp.attestRepair(id);
        assertEq(uint8(gp.getClaim(id, 1).state), uint8(GadgetPass.ClaimState.Repaired));
        uint256 id2 = _covered();
        vm.prank(primary);
        gp.attestRepair(id2);
        assertEq(uint8(gp.getClaim(id2, 1).state), uint8(GadgetPass.ClaimState.Repaired));
    }

    function test_repair_unauthorisedCallers() public {
        uint256 id = _covered();
        vm.prank(shop);
        vm.expectRevert(GadgetPass.NotOwner.selector);
        gp.confirmRepair(id);
        vm.prank(stranger);
        vm.expectRevert(GadgetPass.NotOwner.selector);
        gp.confirmRepair(id);
        vm.prank(shop);
        vm.expectRevert(GadgetPass.NotRepairer.selector);
        gp.attestRepair(id);
        vm.prank(buyer);
        vm.expectRevert(GadgetPass.NotRepairer.selector);
        gp.attestRepair(id);
        vm.prank(stranger);
        vm.expectRevert(GadgetPass.NotRepairer.selector);
        gp.attestRepair(id);
    }

    function test_repair_deadlineBoundary() public {
        uint256 id = _covered();
        uint256 deadline = gp.getClaim(id, 1).repairDeadline;
        vm.warp(deadline + 1);
        vm.prank(buyer);
        vm.expectRevert(GadgetPass.TooLate.selector);
        gp.confirmRepair(id);
        vm.prank(primary);
        vm.expectRevert(GadgetPass.TooLate.selector);
        gp.attestRepair(id);

        uint256 id2 = _covered();
        vm.warp(gp.getClaim(id2, 1).repairDeadline); // the deadline second itself is still in time
        vm.prank(buyer);
        gp.confirmRepair(id2);
    }

    function test_repair_notWhenFiled() public {
        uint256 id = _filed();
        vm.prank(buyer);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.confirmRepair(id);
        vm.prank(primary);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.attestRepair(id);
    }

    function test_settle_afterDeadlinePaysOwner() public {
        uint256 id = _covered();
        uint256 deadline = gp.getClaim(id, 1).repairDeadline;
        vm.warp(deadline);
        vm.prank(stranger);
        vm.expectRevert(GadgetPass.TooEarly.selector);
        gp.settle(id);
        vm.warp(deadline + 1);
        vm.expectEmit(true, true, true, true);
        emit GadgetPass.ClaimPaidOut(id, 1, shop, buyer, DEPOSIT);
        vm.prank(stranger); // anyone
        gp.settle(id);
        assertEq(token.balanceOf(buyer), DEPOSIT);
        assertEq(token.balanceOf(address(gp)), 0);
        assertEq(uint8(gp.getClaim(id, 1).state), uint8(GadgetPass.ClaimState.PaidOut));
        assertEq(uint8(gp.getPass(id).state), uint8(GadgetPass.PassState.Closed));
    }

    function test_settle_doubleSettleReverts() public {
        uint256 id = _covered();
        vm.warp(block.timestamp + REPAIR + 1);
        gp.settle(id);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.settle(id);
        assertEq(token.balanceOf(buyer), DEPOSIT, "paid exactly once");
    }

    function test_settle_notIfRepairedOrFiledOrUnknown() public {
        uint256 id = _covered();
        vm.prank(buyer);
        gp.confirmRepair(id);
        vm.warp(block.timestamp + 365 days);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.settle(id);

        uint256 id2 = _filed();
        vm.warp(block.timestamp + 365 days);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.settle(id2);

        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.settle(12345);
    }

    function test_settle_shopCannotWithdrawAfterPayout() public {
        uint256 id = _covered();
        vm.warp(block.timestamp + REPAIR + 1);
        gp.settle(id);
        vm.warp(block.timestamp + 1000 days);
        vm.prank(shop);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.withdrawDeposit(id);
    }

    function test_repairedPassCanBeClaimedAgainAndPaidLater() public {
        uint256 id = _covered();
        vm.prank(buyer);
        gp.confirmRepair(id);
        vm.prank(buyer);
        gp.fileClaim(id, 1, 0, 0);
        vm.prank(primary);
        gp.submitFinding(id, _finding(1, false, false, false, false), 0);
        vm.warp(block.timestamp + REPAIR + 1);
        gp.settle(id);
        assertEq(token.balanceOf(buyer), DEPOSIT);
        assertEq(gp.getPass(id).claimCount, 2);
    }

    // ============================================================== withdrawals

    function test_withdraw_boundariesAndAuthorisation() public {
        uint256 id = _pass();
        uint256 releaseAt = gp.coverageEnd(id) + GRACE;
        vm.warp(releaseAt - 1);
        vm.prank(shop);
        vm.expectRevert(GadgetPass.TooEarly.selector);
        gp.withdrawDeposit(id);
        vm.warp(releaseAt);
        vm.prank(stranger);
        vm.expectRevert(GadgetPass.NotShop.selector);
        gp.withdrawDeposit(id);
        vm.prank(buyer);
        vm.expectRevert(GadgetPass.NotShop.selector);
        gp.withdrawDeposit(id);
        vm.prank(shop);
        gp.withdrawDeposit(id);
        assertEq(token.balanceOf(shop), DEPOSIT);
        assertEq(uint8(gp.getPass(id).state), uint8(GadgetPass.PassState.Closed));
        vm.prank(shop);
        vm.expectRevert(GadgetPass.WrongState.selector); // not twice
        gp.withdrawDeposit(id);
    }

    function test_withdraw_blockedWhileClaimOpen() public {
        uint256 id = _filed();
        vm.warp(gp.coverageEnd(id) + GRACE + 1);
        vm.prank(shop);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.withdrawDeposit(id);
        uint256 id2 = _covered(); // covered and unrepaired: still blocked until settled
        vm.warp(block.timestamp + 365 days);
        vm.prank(shop);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.withdrawDeposit(id2);
    }

    function test_withdraw_notBeforeActivation() public {
        vm.prank(shop);
        uint256 id = gp.createPass(_params(address(proc), CIRCUIT));
        vm.prank(shop);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.withdrawDeposit(id);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.coverageEnd(id);
    }

    function test_withdraw_afterRepairedClaimOnceWindowEnds() public {
        uint256 id = _covered();
        vm.prank(buyer);
        gp.confirmRepair(id);
        vm.warp(gp.coverageEnd(id) + GRACE);
        vm.prank(shop);
        gp.withdrawDeposit(id);
        assertEq(token.balanceOf(shop), DEPOSIT);
    }

    // ================================================================== transfer

    function test_transfer_happyPathKeepsClockAndMovesRights() public {
        uint256 id = _pass();
        uint256 start = gp.getPass(id).startedAt;
        vm.warp(start + 20 days);
        vm.prank(buyer);
        gp.offerTransfer(id, buyer2);
        vm.prank(buyer2);
        gp.acceptTransfer(id);
        GadgetPass.Pass memory s = gp.getPass(id);
        assertEq(s.owner, buyer2);
        assertEq(s.startedAt, start, "warranty does not restart");
        assertEq(s.pendingOwner, address(0));

        vm.prank(buyer);
        vm.expectRevert(GadgetPass.NotOwner.selector);
        gp.fileClaim(id, 0, 0, 0);
        vm.prank(buyer2);
        gp.fileClaim(id, 0, 0, 0);
        assertEq(gp.getClaim(id, 1).daysAtFiling, 20);
        vm.prank(primary); // and the new owner receives the payout
        gp.submitFinding(id, _cleanFinding(), 0);
        vm.warp(block.timestamp + REPAIR + 1);
        gp.settle(id);
        assertEq(token.balanceOf(buyer2), DEPOSIT);
        assertEq(token.balanceOf(buyer), 0);
    }

    function test_transfer_unauthorised() public {
        uint256 id = _pass();
        vm.prank(stranger);
        vm.expectRevert(GadgetPass.NotOwner.selector);
        gp.offerTransfer(id, stranger);
        vm.prank(shop);
        vm.expectRevert(GadgetPass.NotOwner.selector);
        gp.offerTransfer(id, shop);
        vm.prank(buyer2);
        vm.expectRevert(GadgetPass.NoOffer.selector); // nothing offered
        gp.acceptTransfer(id);
        vm.prank(buyer);
        gp.offerTransfer(id, buyer2);
        vm.prank(stranger);
        vm.expectRevert(GadgetPass.NoOffer.selector); // offered to someone else
        gp.acceptTransfer(id);
    }

    function test_transfer_roleConflicts() public {
        uint256 id = _pass();
        vm.startPrank(buyer);
        vm.expectRevert(GadgetPass.RoleConflict.selector);
        gp.offerTransfer(id, shop);
        vm.expectRevert(GadgetPass.RoleConflict.selector);
        gp.offerTransfer(id, primary);
        vm.expectRevert(GadgetPass.RoleConflict.selector);
        gp.offerTransfer(id, backup);
        vm.expectRevert(GadgetPass.RoleConflict.selector);
        gp.offerTransfer(id, buyer);
        vm.stopPrank();
    }

    function test_transfer_offerCanBeWithdrawn() public {
        uint256 id = _pass();
        vm.startPrank(buyer);
        gp.offerTransfer(id, buyer2);
        gp.offerTransfer(id, address(0));
        vm.stopPrank();
        vm.prank(buyer2);
        vm.expectRevert(GadgetPass.NoOffer.selector);
        gp.acceptTransfer(id);
    }

    function test_transfer_blockedDuringClaim_offer() public {
        uint256 id = _filed();
        vm.prank(buyer);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.offerTransfer(id, buyer2);
    }

    function test_transfer_blockedDuringClaim_earlierOfferDoesNotSurvive() public {
        uint256 id = _pass();
        vm.prank(buyer);
        gp.offerTransfer(id, buyer2);
        vm.prank(buyer);
        gp.fileClaim(id, 0, 0, 0);
        vm.prank(buyer2); // the claim cleared the offer
        vm.expectRevert(GadgetPass.NoOffer.selector);
        gp.acceptTransfer(id);
        assertEq(gp.getPass(id).owner, buyer);
    }

    function test_transfer_blockedAtEveryOpenClaimState() public {
        uint256 id = _filed(); // Filed
        vm.prank(buyer);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.offerTransfer(id, buyer2);
        vm.prank(primary); // Covered
        gp.submitFinding(id, _cleanFinding(), 0);
        vm.prank(buyer);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.offerTransfer(id, buyer2);
        vm.prank(buyer); // Repaired: the claim is closed, so a transfer is allowed again
        gp.confirmRepair(id);
        vm.prank(buyer);
        gp.offerTransfer(id, buyer2);
        vm.prank(buyer2);
        gp.acceptTransfer(id);
        assertEq(gp.getPass(id).owner, buyer2);
    }

    function test_transfer_acceptRefusedIfAClaimOpensAfterOffer() public {
        // Direct check of the accept-side guard: an offer made while Active, state forced to ClaimOpen by the
        // owner filing, cannot be accepted. (fileClaim clears the offer, so the accept fails either way.)
        uint256 id = _pass();
        vm.prank(buyer);
        gp.offerTransfer(id, buyer2);
        vm.prank(buyer);
        gp.fileClaim(id, 0, 0, 0);
        vm.prank(buyer2);
        vm.expectRevert();
        gp.acceptTransfer(id);
        assertEq(gp.getPass(id).owner, buyer);
    }

    function test_transfer_notAfterClose() public {
        uint256 id = _pass();
        vm.prank(buyer);
        gp.offerTransfer(id, buyer2);
        vm.warp(gp.coverageEnd(id) + GRACE);
        vm.prank(shop);
        gp.withdrawDeposit(id);
        vm.prank(buyer2);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.acceptTransfer(id);
        vm.prank(buyer);
        vm.expectRevert(GadgetPass.WrongState.selector);
        gp.offerTransfer(id, buyer2);
    }

    // ================================================================= reentrancy

    function _reentrantPass(ReentrantToken evil, GadgetPass g) internal returns (uint256 id) {
        evil.mint(shop, DEPOSIT);
        vm.prank(shop);
        id = g.createPass(_params(address(proc), CIRCUIT));
        vm.prank(buyer);
        g.accept(id);
        vm.startPrank(shop);
        evil.approve(address(g), DEPOSIT);
        g.fund(id);
        vm.stopPrank();
    }

    function test_reentrancy_settleBlocked() public {
        ReentrantToken evil = new ReentrantToken();
        GadgetPass g = new GadgetPass(IERC20(address(evil)));
        uint256 id = _reentrantPass(evil, g);
        vm.prank(buyer);
        g.fileClaim(id, 0, 0, 0);
        vm.prank(primary);
        g.submitFinding(id, _cleanFinding(), 0);
        vm.warp(block.timestamp + REPAIR + 1);
        evil.arm(address(g), id, 1);
        g.settle(id);
        assertTrue(evil.attempted());
        assertTrue(evil.reentryBlocked(), "reentrant settle was rejected");
        assertEq(evil.balanceOf(buyer), DEPOSIT, "paid once");
    }

    function test_reentrancy_withdrawBlocked() public {
        ReentrantToken evil = new ReentrantToken();
        GadgetPass g = new GadgetPass(IERC20(address(evil)));
        uint256 id = _reentrantPass(evil, g);
        vm.warp(g.coverageEnd(id) + GRACE);
        evil.arm(address(g), id, 2);
        vm.prank(shop);
        g.withdrawDeposit(id);
        assertTrue(evil.attempted());
        assertTrue(evil.reentryBlocked());
        assertEq(evil.balanceOf(shop), DEPOSIT);
    }

    function test_reentrancy_markUnassessedBlocked() public {
        ReentrantToken evil = new ReentrantToken();
        GadgetPass g = new GadgetPass(IERC20(address(evil)));
        uint256 id = _reentrantPass(evil, g);
        vm.prank(buyer);
        g.fileClaim(id, 0, 0, 0);
        vm.warp(block.timestamp + 2 * RESP + 1);
        evil.arm(address(g), id, 4);
        g.markUnassessed(id);
        assertTrue(evil.attempted());
        assertTrue(evil.reentryBlocked(), "reentrant markUnassessed was rejected");
        assertEq(evil.balanceOf(buyer), DEPOSIT, "paid once");
    }

    // ============================================================== safe transfers

    function test_safeTransfer_falseReturnRevertsFunding() public {
        FalseReturnToken bad = new FalseReturnToken();
        GadgetPass g = new GadgetPass(IERC20(address(bad)));
        vm.prank(shop);
        uint256 id = g.createPass(_params(address(proc), CIRCUIT));
        bad.mint(shop, DEPOSIT);
        vm.startPrank(shop);
        bad.approve(address(g), DEPOSIT);
        bad.setFailing(true);
        vm.expectRevert(); // SafeERC20 treats a false return as failure
        g.fund(id);
        vm.stopPrank();
        assertFalse(g.getPass(id).funded, "state rolled back");
    }

    function test_safeTransfer_falseReturnRevertsPayout() public {
        FalseReturnToken bad = new FalseReturnToken();
        GadgetPass g = new GadgetPass(IERC20(address(bad)));
        vm.prank(shop);
        uint256 id = g.createPass(_params(address(proc), CIRCUIT));
        vm.prank(buyer);
        g.accept(id);
        bad.mint(shop, DEPOSIT);
        vm.startPrank(shop);
        bad.approve(address(g), DEPOSIT);
        g.fund(id);
        vm.stopPrank();
        vm.prank(buyer);
        g.fileClaim(id, 0, 0, 0);
        vm.prank(primary);
        g.submitFinding(id, _cleanFinding(), 0);
        vm.warp(block.timestamp + REPAIR + 1);
        bad.setFailing(true);
        vm.expectRevert();
        g.settle(id);
        assertEq(
            uint8(g.getClaim(id, 1).state), uint8(GadgetPass.ClaimState.Covered), "not marked paid when transfer failed"
        );
        bad.setFailing(false);
        g.settle(id);
        assertEq(bad.balanceOf(buyer), DEPOSIT);
    }

    // ===================================================== untrusted processor output

    function _roguePass(RogueProcessor rogue) internal returns (uint256 id) {
        id = _activePass(address(rogue), 1);
        vm.prank(buyer);
        gp.fileClaim(id, 0, 0, 0);
    }

    function test_rogue_badOutputRejected() public {
        RogueProcessor rogue = new RogueProcessor();
        uint256 id = _roguePass(rogue);
        // empty; bits above nOut; covered=0 with code 0; covered=0 with the unused code 5; covered=1 with code 1
        bytes[5] memory invalid = [bytes(hex""), hex"10", hex"00", hex"0a", hex"03"];
        for (uint256 i = 0; i < invalid.length; i++) {
            rogue.setReply(invalid[i]);
            vm.prank(primary);
            vm.expectRevert(GadgetPass.BadCircuitOutput.selector);
            gp.submitFinding(id, _cleanFinding(), 0);
        }
        rogue.setReply(hex"01"); // a well-formed "covered" is accepted
        vm.prank(primary);
        gp.submitFinding(id, _cleanFinding(), 0);
        assertEq(uint8(gp.getClaim(id, 1).state), uint8(GadgetPass.ClaimState.Covered));
    }

    function test_rogue_revertingProcessorCannotTrapFunds() public {
        RogueProcessor rogue = new RogueProcessor();
        uint256 id = _roguePass(rogue);
        rogue.setRevert(true);
        vm.prank(primary);
        vm.expectRevert(GadgetPass.BadCircuitOutput.selector);
        gp.submitFinding(id, _cleanFinding(), 0);
        // the claim falls through to "unassessed": this path never calls the circuit, so the deposit is paid to the owner
        uint256 owner0 = token.balanceOf(buyer);
        vm.warp(block.timestamp + 2 * RESP + 1);
        gp.markUnassessed(id);
        assertEq(token.balanceOf(buyer), owner0 + DEPOSIT);
        assertEq(token.balanceOf(address(gp)), 0);
    }

    function test_rogue_gasBombIsCapped() public {
        RogueProcessor rogue = new RogueProcessor();
        uint256 id = _roguePass(rogue);
        rogue.setGasBomb(true);
        vm.prank(primary);
        vm.expectRevert(GadgetPass.BadCircuitOutput.selector);
        gp.submitFinding{gas: 8_000_000}(id, _cleanFinding(), 0);
    }

    function test_processorAddressIsPerPass() public {
        // Two passes can point at two different processors. The contract never looks one up by number.
        MockProcessor other = new MockProcessor();
        other.setCircuit(1, _fixtureNetlist(), 7, 4);
        uint256 a = _pass();
        uint256 b = _activePass(address(other), 1);
        assertEq(gp.getPass(a).processor, address(proc));
        assertEq(gp.getPass(b).processor, address(other));
        assertEq(gp.getPass(b).circuitId, 1);
    }

    // =========================================================== balance accounting

    function testFuzz_depositIsAlwaysAccountedFor(uint8 path) public {
        uint256 id = _covered();
        assertEq(token.balanceOf(address(gp)), DEPOSIT);
        path = path % 3;
        if (path == 0) {
            vm.warp(block.timestamp + REPAIR + 1);
            gp.settle(id);
            assertEq(token.balanceOf(buyer), DEPOSIT);
        } else if (path == 1) {
            vm.prank(buyer);
            gp.confirmRepair(id);
            vm.warp(gp.coverageEnd(id) + GRACE);
            vm.prank(shop);
            gp.withdrawDeposit(id);
            assertEq(token.balanceOf(shop), DEPOSIT);
        } else {
            vm.prank(primary);
            gp.attestRepair(id);
            assertEq(token.balanceOf(address(gp)), DEPOSIT);
        }
        assertEq(token.balanceOf(buyer) + token.balanceOf(shop) + token.balanceOf(address(gp)), DEPOSIT);
    }
}

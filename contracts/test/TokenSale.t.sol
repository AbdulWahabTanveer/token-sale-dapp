// SPDX-License-Identifier: MIT
pragma solidity 0.8.36;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Hashes} from "@openzeppelin/contracts/utils/cryptography/Hashes.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {HalftideToken} from "../src/HalftideToken.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";
import {TokenSale} from "../src/TokenSale.sol";
import {SaleFixture} from "./SaleFixture.sol";

contract ReentrantUSDC is MockUSDC {
    function transferFrom(address, address, uint256) public override returns (bool) {
        TokenSale(msg.sender).buyPublic(1, address(0));
        return true;
    }
}

contract TokenSaleTest is SaleFixture {
    function setUp() public {
        deploySale();
        fundSale();
    }

    // Funding and configuration

    function test_FundTakesEverythingTheSaleCouldOwe() public {
        // 10,000 USDC at 0.08, plus the referral pool.
        assertEq(sale.tokensRequired(), 125_000e18 + 500e18);
        assertEq(token.balanceOf(address(sale)), sale.tokensRequired());

        vm.expectRevert(TokenSale.AlreadyFunded.selector);
        sale.fund();
    }

    function test_FundEmits() public {
        sale = new TokenSale(config());
        vm.startPrank(owner);
        token.approve(address(sale), type(uint256).max);
        vm.expectEmit(address(sale));
        emit TokenSale.Funded(sale.tokensRequired());
        sale.fund();
    }

    function test_NobodyBuysFromAnUnfundedSale() public {
        sale = new TokenSale(config());
        vm.warp(sale.publicStart());
        approve(buyers[0], 100 * USDC);
        vm.expectRevert(TokenSale.NotFunded.selector);
        sale.buyPublic(100 * USDC, address(0));
    }

    function test_BadConfig() public {
        TokenSale.Config memory c = config();
        c.token = IERC20(address(usdc));
        rejects(c, "token");
        c = config();
        c.token = new MockUSDC();
        rejects(c, "token decimals");
        c = config();
        c.usdc = new HalftideToken(owner, 1);
        rejects(c, "usdc decimals");
        c = config();
        c.privateStart = c.privateEnd;
        rejects(c, "rounds");
        c = config();
        c.privateEnd = c.publicStart + 1;
        rejects(c, "rounds");
        c = config();
        c.publicStart = c.publicEnd;
        rejects(c, "rounds");
        c = config();
        vm.warp(c.publicEnd);
        rejects(c, "rounds");
        vm.warp(c.privateStart);
        c = config();
        c.vesting = 0;
        rejects(c, "vesting");
        c = config();
        c.cliff = c.vesting + 1;
        rejects(c, "vesting");
        c = config();
        c.privatePrice = 0;
        rejects(c, "private price");
        c.privatePrice = 1e18 + 1;
        rejects(c, "private price");
        c = config();
        c.publicPrice = 0;
        rejects(c, "public price");
        c.publicPrice = 1e18 + 1;
        rejects(c, "public price");
        c = config();
        c.softCap = 0;
        rejects(c, "caps");
        c.softCap = c.hardCap + 1;
        rejects(c, "caps");
        c = config();
        c.referralBps = 1001;
        rejects(c, "referral");
    }

    // Private round

    function test_PrivateBuy() public {
        vm.warp(sale.privateStart());
        approve(buyers[0], 800 * USDC);
        vm.expectEmit(address(sale));
        emit TokenSale.Purchased(buyers[0], true, 800 * USDC, 10_000e18);
        sale.buyPrivate(800 * USDC, caps[0], proofOf(0), address(0));

        (uint128 paidPrivate, uint128 paidPublic, uint128 bought, , ) = sale.positions(buyers[0]);
        assertEq(paidPrivate, 800 * USDC);
        assertEq(paidPublic, 0);
        assertEq(bought, 10_000e18);
        assertEq(sale.privateRaised(), 800 * USDC);
        assertEq(usdc.balanceOf(address(sale)), 800 * USDC);
    }

    function test_PrivateCapCountsEarlierPurchases() public {
        vm.warp(sale.privateStart());
        buyPrivate(0, 2_900 * USDC, address(0));
        approve(buyers[0], 101 * USDC);
        bytes32[] memory proof = proofOf(0);
        vm.expectRevert(abi.encodeWithSelector(TokenSale.BuyerCapExceeded.selector, 100 * USDC));
        sale.buyPrivate(101 * USDC, caps[0], proof, address(0));
        sale.buyPrivate(100 * USDC, caps[0], proof, address(0));
    }

    function test_AllowlistRejectsAnotherCapOrBuyer() public {
        vm.warp(sale.privateStart());
        bytes32[] memory proof = proofOf(0);

        vm.startPrank(buyers[0]);
        vm.expectRevert(TokenSale.NotOnAllowlist.selector);
        sale.buyPrivate(1, caps[0] + 1, proof, address(0));
        vm.stopPrank();

        vm.prank(stranger);
        vm.expectRevert(TokenSale.NotOnAllowlist.selector);
        sale.buyPrivate(1, caps[0], proof, address(0));
    }

    /// The same wallet in two leaves gets the larger cap, never the sum.
    function test_ListedTwice() public {
        TokenSale.Config memory c = config();
        bytes32 small = keccak256(bytes.concat(keccak256(abi.encode(buyers[0], 100 * USDC))));
        c.allowlistRoot = Hashes.commutativeKeccak256(leaf(0), small);
        sale = new TokenSale(c);
        fundSale();
        vm.warp(sale.privateStart());
        approve(buyers[0], 5_000 * USDC);

        bytes32[] memory proof = new bytes32[](1);
        proof[0] = small;
        sale.buyPrivate(caps[0], caps[0], proof, address(0));
        proof[0] = leaf(0);
        vm.expectRevert(abi.encodeWithSelector(TokenSale.BuyerCapExceeded.selector, 0));
        sale.buyPrivate(1, 100 * USDC, proof, address(0));
    }

    // Public round

    function test_PublicBuyHasItsOwnPriceAndCap() public {
        vm.warp(sale.privateStart());
        buyPrivate(0, caps[0], address(0));
        vm.warp(sale.publicStart());
        buyPublic(buyers[0], 2_000 * USDC, address(0));

        (, uint128 paidPublic, uint128 bought, , ) = sale.positions(buyers[0]);
        assertEq(paidPublic, 2_000 * USDC);
        assertEq(bought, 37_500e18 + 20_000e18);

        approve(buyers[0], 1);
        vm.expectRevert(abi.encodeWithSelector(TokenSale.BuyerCapExceeded.selector, 0));
        sale.buyPublic(1, address(0));
    }

    function test_RoundWindows() public {
        uint256[4] memory closedPrivate = [
            sale.privateStart() - 1,
            sale.privateEnd(),
            sale.publicStart(),
            sale.publicEnd()
        ];
        uint256[4] memory closedPublic = [
            sale.privateStart(),
            sale.privateEnd(),
            sale.publicStart() - 1,
            sale.publicEnd()
        ];
        bytes32[] memory proof = proofOf(0);
        approve(buyers[0], 100 * USDC);
        for (uint256 i; i < 4; i++) {
            vm.warp(closedPrivate[i]);
            vm.expectRevert(TokenSale.RoundClosed.selector);
            sale.buyPrivate(1 * USDC, caps[0], proof, address(0));

            vm.warp(closedPublic[i]);
            vm.expectRevert(TokenSale.RoundClosed.selector);
            sale.buyPublic(1 * USDC, address(0));
        }
        vm.warp(sale.privateEnd() - 1);
        sale.buyPrivate(1 * USDC, caps[0], proof, address(0));
        vm.warp(sale.publicEnd() - 1);
        sale.buyPublic(1 * USDC, address(0));
    }

    function test_ZeroAmount() public {
        vm.warp(sale.publicStart());
        vm.expectRevert(TokenSale.ZeroAmount.selector);
        sale.buyPublic(0, address(0));
    }

    function test_HardCapIsExactAndClosesTheSaleEarly() public {
        fillTo(9_500 * USDC);
        address last = makeAddr("last");
        approve(last, 501 * USDC);
        vm.expectRevert(abi.encodeWithSelector(TokenSale.HardCapExceeded.selector, 500 * USDC));
        sale.buyPublic(501 * USDC, address(0));
        sale.buyPublic(500 * USDC, address(0));

        assertLt(block.timestamp, sale.publicEnd());
        sale.finalize();
        assertEq(uint8(sale.status()), uint8(TokenSale.Status.Successful));

        // Still inside the public window, and still no way in.
        vm.expectRevert(abi.encodeWithSelector(TokenSale.HardCapExceeded.selector, 0));
        sale.buyPublic(1, address(0));
    }

    // Permit

    function test_BuyWithPermitNeedsNoApproval() public {
        vm.warp(sale.privateStart());
        usdc.mint(buyers[0], 100 * USDC);
        TokenSale.Permit memory p = sign(0, 100 * USDC);
        bytes32[] memory proof = proofOf(0);
        vm.prank(buyers[0]);
        sale.buyPrivateWithPermit(100 * USDC, caps[0], proof, address(0), p);
        assertEq(sale.totalRaised(), 100 * USDC);
        assertEq(usdc.allowance(buyers[0], address(sale)), 0);
    }

    function test_FrontRunPermitDoesNotBlockTheBuyer() public {
        vm.warp(sale.publicStart());
        usdc.mint(buyers[0], 100 * USDC);
        TokenSale.Permit memory p = sign(0, 100 * USDC);

        vm.prank(stranger);
        usdc.permit(buyers[0], address(sale), 100 * USDC, p.deadline, p.v, p.r, p.s);

        vm.prank(buyers[0]);
        sale.buyPublicWithPermit(100 * USDC, address(0), p);
        assertEq(sale.totalRaised(), 100 * USDC);
    }

    function test_BadPermit() public {
        vm.warp(sale.publicStart());
        TokenSale.Permit memory p = sign(0, 100 * USDC);
        vm.prank(buyers[0]);
        vm.expectRevert(TokenSale.PermitFailed.selector);
        sale.buyPublicWithPermit(101 * USDC, address(0), p);
    }

    // Referrals

    function test_ReferralCreditsThreePercent() public {
        vm.warp(sale.privateStart());
        buyPrivate(0, 80 * USDC, address(0));
        approve(buyers[1], 800 * USDC);
        bytes32[] memory proof = proofOf(1);
        vm.expectEmit(address(sale));
        emit TokenSale.ReferralCredited(buyers[0], buyers[1], 300e18);
        sale.buyPrivate(800 * USDC, caps[1], proof, buyers[0]);

        (, , , uint128 bonus, ) = sale.positions(buyers[0]);
        assertEq(bonus, 300e18);
    }

    function test_EmptyReferralPoolDoesNotBlockBuying() public {
        vm.warp(sale.publicStart());
        buyPublic(buyers[0], 1 * USDC, address(0));
        buyPublic(buyers[1], 2_000 * USDC, buyers[0]);
        assertEq(sale.totalBonus(), 500e18); // 3% would be 600
        buyPublic(buyers[2], 2_000 * USDC, buyers[0]);
        assertEq(sale.totalBonus(), 500e18);
        assertEq(sale.totalSold(), 10e18 + 40_000e18);
    }

    function test_ReferrerMustBeAnotherBuyer() public {
        vm.warp(sale.publicStart());
        approve(buyers[0], 100 * USDC);
        vm.expectRevert(TokenSale.SelfReferral.selector);
        sale.buyPublic(100 * USDC, buyers[0]);
        vm.expectRevert(TokenSale.ReferrerHasNotBought.selector);
        sale.buyPublic(100 * USDC, stranger);
    }

    // Pause

    function test_PauseStopsBuyingOnly() public {
        fillTo(4_000 * USDC);
        address buyer = filler(0);
        vm.prank(owner);
        sale.pause();

        TokenSale.Permit memory p;
        bytes32[] memory proof;
        vm.expectRevert(Pausable.EnforcedPause.selector);
        sale.buyPublic(1, address(0));
        vm.expectRevert(Pausable.EnforcedPause.selector);
        sale.buyPublicWithPermit(1, address(0), p);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        sale.buyPrivate(1, 1, proof, address(0));
        vm.expectRevert(Pausable.EnforcedPause.selector);
        sale.buyPrivateWithPermit(1, 1, proof, address(0), p);

        vm.warp(sale.publicEnd() + sale.vesting());
        sale.finalize();
        vm.prank(buyer);
        sale.claim();
        assertEq(token.balanceOf(buyer), 20_000e18);
    }

    function test_UnpauseReopensBuying() public {
        vm.startPrank(owner);
        sale.pause();
        sale.unpause();
        vm.stopPrank();
        vm.warp(sale.publicStart());
        buyPublic(buyers[0], 1 * USDC, address(0));
    }

    // Settlement

    function test_FinalizeWaitsForTheEnd() public {
        vm.warp(sale.publicEnd() - 1);
        vm.expectRevert(TokenSale.SaleStillOpen.selector);
        sale.finalize();

        vm.warp(sale.publicEnd());
        vm.expectEmit(address(sale));
        emit TokenSale.Finalized(TokenSale.Status.Failed, 0);
        vm.prank(stranger);
        sale.finalize();

        vm.expectRevert(TokenSale.AlreadyFinalized.selector);
        sale.finalize();
    }

    function test_SoftCapBoundary() public {
        uint256 snapshot = vm.snapshotState();
        fillTo(4_000 * USDC - 1);
        vm.warp(sale.publicEnd());
        sale.finalize();
        assertEq(uint8(sale.status()), uint8(TokenSale.Status.Failed));

        vm.revertToState(snapshot);
        fillTo(4_000 * USDC);
        vm.warp(sale.publicEnd());
        sale.finalize();
        assertEq(uint8(sale.status()), uint8(TokenSale.Status.Successful));
    }

    function test_RefundReturnsBothRoundsInFull() public {
        vm.warp(sale.privateStart());
        buyPrivate(0, 700 * USDC, address(0));
        vm.warp(sale.publicStart());
        buyPublic(buyers[0], 55 * USDC, address(0));

        vm.startPrank(buyers[0]);
        vm.expectRevert(TokenSale.SaleNotFailed.selector);
        sale.refund();

        vm.warp(sale.publicEnd());
        sale.finalize();
        vm.expectEmit(address(sale));
        emit TokenSale.Refunded(buyers[0], 755 * USDC);
        sale.refund();
        assertEq(usdc.balanceOf(buyers[0]), 755 * USDC);
        assertEq(sale.reserved(usdc), 0);

        vm.expectRevert(TokenSale.NothingToRefund.selector);
        sale.refund();
        vm.expectRevert(TokenSale.SaleNotSuccessful.selector);
        sale.claim();
    }

    // Vesting

    function test_ClaimFollowsTheSchedule() public {
        fillTo(4_000 * USDC);
        address buyer = filler(0);
        vm.startPrank(buyer);
        vm.expectRevert(TokenSale.SaleNotSuccessful.selector);
        sale.claim();

        vm.warp(sale.publicEnd() + 90 days - 1);
        sale.finalize();
        vm.expectRevert(TokenSale.NothingToClaim.selector);
        sale.claim();

        vm.warp(sale.publicEnd() + 90 days);
        vm.expectEmit(address(sale));
        emit TokenSale.Claimed(buyer, 5_000e18);
        sale.claim();
        vm.expectRevert(TokenSale.NothingToClaim.selector);
        sale.claim();

        vm.warp(sale.publicEnd() + 180 days);
        assertEq(sale.claimable(buyer), 5_000e18);
        vm.warp(sale.publicEnd() + 1000 days);
        sale.claim();
        assertEq(token.balanceOf(buyer), 20_000e18);

        vm.expectRevert(TokenSale.SaleNotFailed.selector);
        sale.refund();
    }

    // What the owner can take, and when

    function test_OwnerGetsNothingWhileTheSaleIsOpen() public {
        fillTo(9_000 * USDC);
        vm.startPrank(owner);
        vm.expectRevert(TokenSale.NothingToWithdraw.selector);
        sale.withdraw(usdc, owner);
        vm.expectRevert(TokenSale.NothingToWithdraw.selector);
        sale.withdraw(token, owner);
    }

    function test_AfterSuccessOwnerGetsProceedsAndUnsoldTokensOnly() public {
        fillTo(4_000 * USDC);
        vm.warp(sale.publicEnd());
        sale.finalize();

        vm.startPrank(owner);
        vm.expectEmit(address(sale));
        emit TokenSale.Withdrawn(usdc, stranger, 4_000 * USDC);
        sale.withdraw(usdc, stranger);
        sale.withdraw(token, owner);
        vm.stopPrank();

        assertEq(usdc.balanceOf(stranger), 4_000 * USDC);
        assertEq(token.balanceOf(address(sale)), 40_000e18);
        assertEq(sale.reserved(token), 40_000e18);
    }

    function test_AfterFailureOwnerGetsTheTokensAndNoMoney() public {
        fillTo(3_999 * USDC);
        vm.warp(sale.publicEnd());
        sale.finalize();
        vm.startPrank(owner);
        sale.withdraw(token, owner);
        assertEq(token.balanceOf(owner), SUPPLY);
        vm.expectRevert(TokenSale.NothingToWithdraw.selector);
        sale.withdraw(usdc, owner);
    }

    function test_OwnerCanRescueStrayTransfers() public {
        fillTo(1_000 * USDC);
        usdc.mint(address(sale), 7 * USDC);
        vm.prank(owner);
        sale.withdraw(usdc, owner);
        assertEq(usdc.balanceOf(owner), 7 * USDC);
        assertEq(usdc.balanceOf(address(sale)), 1_000 * USDC);
    }

    function test_OwnerOnly() public {
        bytes memory denied = abi.encodeWithSelector(
            Ownable.OwnableUnauthorizedAccount.selector,
            stranger
        );
        vm.startPrank(stranger);
        vm.expectRevert(denied);
        sale.pause();
        vm.expectRevert(denied);
        sale.unpause();
        vm.expectRevert(denied);
        sale.withdraw(usdc, stranger);
        vm.expectRevert(denied);
        sale.renounceOwnership();
        vm.stopPrank();

        vm.prank(owner);
        vm.expectRevert(TokenSale.RenounceDisabled.selector);
        sale.renounceOwnership();
    }

    /// The payment token calls back into the sale during transferFrom.
    function test_ReentrantPaymentTokenIsStopped() public {
        TokenSale.Config memory c = config();
        c.usdc = new ReentrantUSDC();
        sale = new TokenSale(c);
        fundSale();
        vm.warp(sale.publicStart());
        vm.expectRevert(ReentrancyGuardTransient.ReentrancyGuardReentrantCall.selector);
        sale.buyPublic(1, address(0));
    }

    // Fuzz

    function testFuzz_TokensRoundDown(uint256 amount, uint256 price) public {
        TokenSale.Config memory c = config();
        c.publicPrice = price = bound(price, 1e3, 1e18);
        c.publicCap = c.hardCap;
        sale = new TokenSale(c);
        deal(address(token), owner, sale.tokensRequired());
        fundSale();
        amount = bound(amount, 1, c.hardCap);
        vm.warp(sale.publicStart());
        buyPublic(stranger, amount, address(0));

        (, , uint128 bought, , ) = sale.positions(stranger);
        assertGt(bought, 0);
        assertLe(uint256(bought) * price, amount * 1e18);
        assertGt((uint256(bought) + 1) * price, amount * 1e18);
    }

    function testFuzz_SplittingAPurchaseGainsNothing(uint256 a, uint256 b) public {
        a = bound(a, 1, 1_999 * USDC);
        b = bound(b, 1, 2_000 * USDC - a);
        vm.warp(sale.publicStart());
        buyPublic(buyers[0], a, address(0));
        buyPublic(buyers[0], b, address(0));
        buyPublic(buyers[1], a + b, address(0));
        (, , uint128 split, , ) = sale.positions(buyers[0]);
        (, , uint128 whole, , ) = sale.positions(buyers[1]);
        assertLe(split, whole);
    }

    /// Claiming at any two moments never pays more than claiming once at the later one, and the
    /// last claim always clears the position.
    function testFuzz_ClaimTimingDoesNotMatter(uint256 first, uint256 second) public {
        fillTo(4_000 * USDC);
        vm.warp(sale.publicEnd());
        sale.finalize();
        address early = filler(0);
        address late = filler(1);

        first = bound(first, 90 days, 400 days);
        second = bound(second, first + 1, 401 days);
        vm.warp(sale.publicEnd() + first);
        vm.prank(early);
        sale.claim();
        vm.warp(sale.publicEnd() + second);
        assertEq(token.balanceOf(early) + sale.claimable(early), sale.claimable(late));

        vm.warp(sale.publicEnd() + 402 days);
        assertEq(token.balanceOf(early) + sale.claimable(early), 20_000e18);
    }

    // Helpers

    function rejects(TokenSale.Config memory c, string memory field) private {
        vm.expectRevert(abi.encodeWithSelector(TokenSale.BadConfig.selector, field));
        new TokenSale(c);
    }

    /// Leaves the prank running, so the next calls come from `buyer`.
    function approve(address buyer, uint256 amount) private {
        usdc.mint(buyer, amount);
        vm.stopPrank();
        vm.startPrank(buyer);
        usdc.approve(address(sale), amount);
    }

    function buyPrivate(uint256 i, uint256 amount, address referrer) private {
        approve(buyers[i], amount);
        sale.buyPrivate(amount, caps[i], proofOf(i), referrer);
        vm.stopPrank();
    }

    function buyPublic(address buyer, uint256 amount, address referrer) private {
        approve(buyer, amount);
        sale.buyPublic(amount, referrer);
        vm.stopPrank();
    }

    function filler(uint256 i) private returns (address) {
        return makeAddr(string.concat("filler", vm.toString(i)));
    }

    /// Raises exactly `target` in the public round, 2,000 at a time.
    function fillTo(uint256 target) private {
        vm.warp(sale.publicStart());
        for (uint256 i; target > 0; i++) {
            uint256 amount = target < 2_000 * USDC ? target : 2_000 * USDC;
            buyPublic(filler(i), amount, address(0));
            target -= amount;
        }
    }

    function sign(uint256 i, uint256 amount) private view returns (TokenSale.Permit memory p) {
        p.deadline = block.timestamp + 1 hours;
        bytes32 structHash = keccak256(
            abi.encode(
                keccak256(
                    "Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)"
                ),
                buyers[i],
                address(sale),
                amount,
                usdc.nonces(buyers[i]),
                p.deadline
            )
        );
        (p.v, p.r, p.s) = vm.sign(
            keys[i],
            keccak256(abi.encodePacked("\x19\x01", usdc.DOMAIN_SEPARATOR(), structHash))
        );
    }
}

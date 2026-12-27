// SPDX-License-Identifier: MIT
pragma solidity 0.8.36;

import {TokenSale} from "../src/TokenSale.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";
import {HalftideToken} from "../src/HalftideToken.sol";
import {SaleFixture} from "./SaleFixture.sol";
import {Test} from "forge-std/Test.sol";

/// Random calls from four listed buyers, the owner and time itself. Amounts are allowed to break
/// the caps, so reverts are expected and swallowed; the invariants only look at what is left behind.
contract SaleHandler is Test {
    TokenSale private immutable sale;
    HalftideToken private immutable token;
    MockUSDC private immutable usdc;
    address private immutable owner;
    address[4] private buyers;
    uint256[4] private caps;
    mapping(uint256 => bytes32[]) private proofs;

    uint256 public ownerUsdcBeforeSuccess;
    mapping(address => uint256) public paid;

    constructor(
        TokenSale sale_,
        address owner_,
        address[4] memory buyers_,
        uint256[4] memory caps_,
        bytes32[][4] memory proofs_
    ) {
        (sale, owner, buyers, caps) = (sale_, owner_, buyers_, caps_);
        token = HalftideToken(address(sale_.token()));
        usdc = MockUSDC(address(sale_.usdc()));
        for (uint256 i; i < 4; i++) proofs[i] = proofs_[i];
    }

    function buyPrivate(uint256 who, uint256 amount, uint256 ref) external {
        who = who % 4;
        amount = bound(amount, 1, 3_500e6);
        prepare(buyers[who], amount);
        try sale.buyPrivate(amount, caps[who], proofs[who], referrer(ref)) {
            paid[buyers[who]] += amount;
        } catch {}
        vm.stopPrank();
    }

    function buyPublic(uint256 who, uint256 amount, uint256 ref) external {
        who = who % 4;
        amount = bound(amount, 1, 2_500e6);
        prepare(buyers[who], amount);
        try sale.buyPublic(amount, referrer(ref)) {
            paid[buyers[who]] += amount;
        } catch {}
        vm.stopPrank();
    }

    /// Mostly small steps, so both rounds see real buying, with the odd jump to the end so runs also
    /// get as far as claims and refunds.
    function warp(uint256 by) external {
        bool open = block.timestamp < sale.publicEnd();
        if (open && by % 8 == 0) vm.warp(sale.publicEnd());
        else skip(bound(by, 1 hours, open ? 1 days : 100 days));
    }

    function finalize() external {
        try sale.finalize() {} catch {}
    }

    function claim(uint256 who) external {
        vm.prank(buyers[who % 4]);
        try sale.claim() {} catch {}
    }

    function refund(uint256 who) external {
        address buyer = buyers[who % 4];
        uint256 before = usdc.balanceOf(buyer);
        vm.prank(buyer);
        try sale.refund() {
            assertEq(usdc.balanceOf(buyer) - before, paid[buyer], "refund is not what was paid");
            paid[buyer] = 0;
        } catch {}
    }

    function ownerWithdraws(bool wantsUsdc) external {
        uint256 before = usdc.balanceOf(owner);
        vm.prank(owner);
        if (wantsUsdc) {
            try sale.withdraw(usdc, owner) {} catch {}
        } else {
            try sale.withdraw(token, owner) {} catch {}
        }
        if (sale.status() != TokenSale.Status.Successful) {
            ownerUsdcBeforeSuccess += usdc.balanceOf(owner) - before;
        }
    }

    function togglePause() external {
        bool paused = sale.paused();
        vm.prank(owner);
        paused ? sale.unpause() : sale.pause();
    }

    function prepare(address buyer, uint256 amount) private {
        usdc.mint(buyer, amount);
        vm.startPrank(buyer);
        usdc.approve(address(sale), amount);
    }

    /// Half the purchases have no referrer. The rest name a listed buyer, sometimes the caller.
    function referrer(uint256 seed) private view returns (address) {
        return seed % 2 == 0 ? address(0) : buyers[(seed / 2) % 4];
    }
}

contract TokenSaleInvariants is SaleFixture {
    SaleHandler private handler;

    function setUp() public {
        deploySale();
        // A low hard cap on purpose. With the fixture's 10,000 the random buyers never got near it, and
        // these invariants passed on a contract with the hard cap check removed.
        TokenSale.Config memory c = config();
        c.softCap = 2_000e6;
        c.hardCap = 5_000e6;
        sale = new TokenSale(c);
        fundSale();
        vm.warp(sale.privateStart());
        handler = new SaleHandler(
            sale,
            owner,
            buyers,
            caps,
            [proofOf(0), proofOf(1), proofOf(2), proofOf(3)]
        );
        targetContract(address(handler));
    }

    function invariant_TokensCoverEverythingOwed() public view {
        if (sale.status() == TokenSale.Status.Failed) return;
        uint256 owed;
        for (uint256 i; i < 4; i++) {
            (, , uint128 bought, uint128 bonus, uint128 claimed) = sale.positions(buyers[i]);
            owed += uint256(bought) + bonus - claimed;
        }
        assertGe(sale.reserved(token), owed);
        assertGe(token.balanceOf(address(sale)), sale.reserved(token));
    }

    function invariant_UsdcCoversEveryRefundUntilSuccess() public view {
        assertEq(handler.ownerUsdcBeforeSuccess(), 0);
        if (sale.status() == TokenSale.Status.Successful) return;
        uint256 owed;
        for (uint256 i; i < 4; i++) owed += handler.paid(buyers[i]);
        assertEq(sale.reserved(usdc), owed);
        assertEq(usdc.balanceOf(address(sale)), owed);
    }

    function invariant_CapsHold() public view {
        assertLe(sale.totalRaised(), sale.hardCap());
        assertLe(sale.totalBonus(), sale.referralPool());
        for (uint256 i; i < 4; i++) {
            (uint128 paidPrivate, uint128 paidPublic, , , ) = sale.positions(buyers[i]);
            assertLe(paidPrivate, caps[i]);
            assertLe(paidPublic, sale.publicCap());
        }
    }

    function invariant_NobodyClaimsMoreThanTheyHave() public view {
        for (uint256 i; i < 4; i++) {
            (, , uint128 bought, uint128 bonus, uint128 claimed) = sale.positions(buyers[i]);
            assertLe(claimed, uint256(bought) + bonus);
            assertEq(token.balanceOf(buyers[i]), claimed);
        }
    }
}

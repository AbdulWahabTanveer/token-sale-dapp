// SPDX-License-Identifier: MIT
pragma solidity 0.8.36;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";

/// @title Two-round token sale paid in a 6-decimal stablecoin, with refunds and vesting.
/// @notice Buyers name an exact stablecoin amount. If the soft cap is met they claim tokens on a
/// cliff and linear schedule; if it is not, they take back exactly what they paid.
/// @dev Fee-on-transfer and rebasing payment tokens are not supported.
contract TokenSale is Ownable2Step, Pausable, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;
    using SafeCast for uint256;

    enum Status {
        Active,
        Successful,
        Failed
    }

    struct Config {
        address owner;
        IERC20 token;
        IERC20 usdc;
        uint64 privateStart;
        uint64 privateEnd;
        uint64 publicStart;
        uint64 publicEnd;
        uint64 cliff;
        uint64 vesting;
        uint256 privatePrice;
        uint256 publicPrice;
        uint256 publicCap;
        uint256 softCap;
        uint256 hardCap;
        bytes32 allowlistRoot;
        uint256 referralPool;
        uint256 referralBps;
    }

    struct Position {
        uint128 paidPrivate;
        uint128 paidPublic;
        uint128 bought;
        uint128 bonus;
        uint128 claimed;
    }

    struct Permit {
        uint256 deadline;
        uint8 v;
        bytes32 r;
        bytes32 s;
    }

    error BadConfig(string field);
    error AlreadyFunded();
    error NotFunded();
    error RoundClosed();
    error NotOnAllowlist();
    error ZeroAmount();
    error BuyerCapExceeded(uint256 remaining);
    error HardCapExceeded(uint256 remaining);
    error SelfReferral();
    error ReferrerHasNotBought();
    error PermitFailed();
    error SaleStillOpen();
    error AlreadyFinalized();
    error SaleNotSuccessful();
    error SaleNotFailed();
    error NothingToClaim();
    error NothingToRefund();
    error NothingToWithdraw();
    error RenounceDisabled();

    event Funded(uint256 amount);
    event Purchased(address indexed buyer, bool indexed privateRound, uint256 paid, uint256 tokens);
    event ReferralCredited(address indexed referrer, address indexed buyer, uint256 bonus);
    event Finalized(Status status, uint256 raised);
    event Claimed(address indexed buyer, uint256 tokens);
    event Refunded(address indexed buyer, uint256 paid);
    event Withdrawn(IERC20 indexed asset, address indexed to, uint256 amount);

    IERC20 public immutable token;
    IERC20 public immutable usdc;

    uint256 public immutable privateStart;
    uint256 public immutable privateEnd;
    uint256 public immutable publicStart;
    /// @notice End of the sale, and the moment vesting is counted from.
    uint256 public immutable publicEnd;
    /// @notice Seconds after `publicEnd` before anything can be claimed.
    uint256 public immutable cliff;
    /// @notice Seconds after `publicEnd` until everything can be claimed. Includes the cliff.
    uint256 public immutable vesting;

    /// @notice Stablecoin base units for one whole token.
    uint256 public immutable privatePrice;
    /// @notice Stablecoin base units for one whole token.
    uint256 public immutable publicPrice;
    /// @notice Most one wallet can pay in the public round, on top of its private purchases.
    uint256 public immutable publicCap;
    uint256 public immutable softCap;
    uint256 public immutable hardCap;
    bytes32 public immutable allowlistRoot;

    uint256 public immutable referralPool;
    uint256 public immutable referralBps;
    /// @notice Tokens that must be deposited before the first purchase.
    uint256 public immutable tokensRequired;

    Status public status;
    bool public funded;
    uint256 public totalRaised;
    uint256 public privateRaised;
    uint256 public totalRefunded;
    uint256 public totalSold;
    uint256 public totalBonus;
    uint256 public totalClaimed;

    mapping(address buyer => Position) public positions;

    constructor(Config memory c) Ownable(c.owner) {
        if (address(c.token) == address(c.usdc)) revert BadConfig("token");
        if (IERC20Metadata(address(c.token)).decimals() != 18) revert BadConfig("token decimals");
        if (IERC20Metadata(address(c.usdc)).decimals() != 6) revert BadConfig("usdc decimals");
        if (
            c.privateStart >= c.privateEnd ||
            c.privateEnd > c.publicStart ||
            c.publicStart >= c.publicEnd ||
            c.publicEnd <= block.timestamp
        ) revert BadConfig("rounds");
        if (c.vesting == 0 || c.cliff > c.vesting) revert BadConfig("vesting");
        // Above 1e18 a single base unit would buy zero tokens.
        if (c.privatePrice == 0 || c.privatePrice > 1e18) revert BadConfig("private price");
        if (c.publicPrice == 0 || c.publicPrice > 1e18) revert BadConfig("public price");
        if (c.softCap == 0 || c.softCap > c.hardCap) revert BadConfig("caps");
        if (c.referralBps > 1000) revert BadConfig("referral");

        token = c.token;
        usdc = c.usdc;
        privateStart = c.privateStart;
        privateEnd = c.privateEnd;
        publicStart = c.publicStart;
        publicEnd = c.publicEnd;
        cliff = c.cliff;
        vesting = c.vesting;
        privatePrice = c.privatePrice;
        publicPrice = c.publicPrice;
        publicCap = c.publicCap;
        softCap = c.softCap;
        hardCap = c.hardCap;
        allowlistRoot = c.allowlistRoot;
        referralPool = c.referralPool;
        referralBps = c.referralBps;

        // The whole hard cap sold at the cheaper price. Purchases round down, so they can't add up
        // to more than this.
        uint256 maxSold = (c.hardCap * 1e18) / Math.min(c.privatePrice, c.publicPrice);
        tokensRequired = uint256((maxSold + c.referralPool).toUint128());
    }

    /// @notice Deposit every token the sale could owe. Buying is closed until this is done.
    function fund() external nonReentrant {
        if (funded) revert AlreadyFunded();
        funded = true;
        emit Funded(tokensRequired);
        token.safeTransferFrom(msg.sender, address(this), tokensRequired);
    }

    /// @notice Buy in the private round. `cap` and `proof` come from the published allowlist.
    function buyPrivate(
        uint256 amount,
        uint256 cap,
        bytes32[] calldata proof,
        address referrer
    ) external nonReentrant whenNotPaused {
        _buyPrivate(amount, cap, proof, referrer);
    }

    /// @notice `buyPrivate` with a signed approval instead of a separate transaction.
    function buyPrivateWithPermit(
        uint256 amount,
        uint256 cap,
        bytes32[] calldata proof,
        address referrer,
        Permit calldata permit
    ) external nonReentrant whenNotPaused {
        _usePermit(amount, permit);
        _buyPrivate(amount, cap, proof, referrer);
    }

    /// @notice Buy in the public round, up to `publicCap` per wallet.
    function buyPublic(uint256 amount, address referrer) external nonReentrant whenNotPaused {
        _buyPublic(amount, referrer);
    }

    /// @notice `buyPublic` with a signed approval instead of a separate transaction.
    function buyPublicWithPermit(
        uint256 amount,
        address referrer,
        Permit calldata permit
    ) external nonReentrant whenNotPaused {
        _usePermit(amount, permit);
        _buyPublic(amount, referrer);
    }

    /// @notice Settle the sale once it has ended or sold out. Anyone can call it, paused or not.
    function finalize() external {
        if (status != Status.Active) revert AlreadyFinalized();
        if (block.timestamp < publicEnd && totalRaised < hardCap) revert SaleStillOpen();
        status = totalRaised >= softCap ? Status.Successful : Status.Failed;
        emit Finalized(status, totalRaised);
    }

    /// @notice Receive the tokens that have vested so far.
    function claim() external nonReentrant {
        if (status != Status.Successful) revert SaleNotSuccessful();
        uint256 amount = claimable(msg.sender);
        if (amount == 0) revert NothingToClaim();
        positions[msg.sender].claimed += amount.toUint128();
        totalClaimed += amount;
        emit Claimed(msg.sender, amount);
        token.safeTransfer(msg.sender, amount);
    }

    /// @notice After a failed sale, take back everything you paid.
    function refund() external nonReentrant {
        if (status != Status.Failed) revert SaleNotFailed();
        Position storage p = positions[msg.sender];
        uint256 paid = uint256(p.paidPrivate) + p.paidPublic;
        if (paid == 0) revert NothingToRefund();
        delete positions[msg.sender];
        totalRefunded += paid;
        emit Refunded(msg.sender, paid);
        usdc.safeTransfer(msg.sender, paid);
    }

    /// @notice Send the owner's share of `asset` to `to`: whatever `reserved` doesn't cover.
    function withdraw(IERC20 asset, address to) external onlyOwner nonReentrant {
        uint256 amount = asset.balanceOf(address(this)) - reserved(asset);
        if (amount == 0) revert NothingToWithdraw();
        emit Withdrawn(asset, to, amount);
        asset.safeTransfer(to, amount);
    }

    /// @notice Stop new purchases. Finalizing, claims and refunds keep working.
    function pause() external onlyOwner {
        _pause();
    }

    /// @notice Allow purchases again. The round windows don't move.
    function unpause() external onlyOwner {
        _unpause();
    }

    /// @notice Disabled: with no owner, the proceeds of a successful sale would be stuck here.
    function renounceOwnership() public view override onlyOwner {
        revert RenounceDisabled();
    }

    /// @notice The part of this contract's `asset` balance that belongs to buyers, or might yet.
    function reserved(IERC20 asset) public view returns (uint256) {
        if (address(asset) == address(usdc)) {
            return status == Status.Successful ? 0 : totalRaised - totalRefunded;
        }
        if (address(asset) == address(token)) {
            if (status == Status.Successful) return totalSold + totalBonus - totalClaimed;
            if (status == Status.Active && funded) return tokensRequired;
        }
        return 0;
    }

    /// @notice Tokens `buyer` could claim right now.
    function claimable(address buyer) public view returns (uint256) {
        if (status != Status.Successful || block.timestamp < publicEnd + cliff) return 0;
        Position storage p = positions[buyer];
        uint256 elapsed = Math.min(block.timestamp - publicEnd, vesting);
        return ((uint256(p.bought) + p.bonus) * elapsed) / vesting - p.claimed;
    }

    function _buyPrivate(
        uint256 amount,
        uint256 cap,
        bytes32[] calldata proof,
        address referrer
    ) private {
        if (block.timestamp < privateStart || block.timestamp >= privateEnd) revert RoundClosed();
        // Same format as OpenZeppelin's StandardMerkleTree. The second hash keeps a leaf from ever being
        // read as an inner node.
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(msg.sender, cap))));
        if (!MerkleProof.verifyCalldata(proof, allowlistRoot, leaf)) revert NotOnAllowlist();

        Position storage p = positions[msg.sender];
        _checkCap(amount, p.paidPrivate, cap);
        p.paidPrivate += amount.toUint128();
        privateRaised += amount;
        _settle(amount, privatePrice, referrer, true);
    }

    function _buyPublic(uint256 amount, address referrer) private {
        if (block.timestamp < publicStart || block.timestamp >= publicEnd) revert RoundClosed();
        Position storage p = positions[msg.sender];
        _checkCap(amount, p.paidPublic, publicCap);
        p.paidPublic += amount.toUint128();
        _settle(amount, publicPrice, referrer, false);
    }

    function _checkCap(uint256 amount, uint256 paid, uint256 cap) private pure {
        // Someone listed twice can prove a smaller cap after using a bigger one.
        uint256 left = Math.saturatingSub(cap, paid);
        if (amount > left) revert BuyerCapExceeded(left);
    }

    /// Status isn't checked: finalizing needs either the end of the public round or a full hard cap,
    /// and each of those already makes every purchase revert.
    function _settle(uint256 amount, uint256 price, address referrer, bool privateRound) private {
        if (!funded) revert NotFunded();
        if (amount == 0) revert ZeroAmount();
        uint256 left = hardCap - totalRaised;
        if (amount > left) revert HardCapExceeded(left);

        uint256 tokens = (amount * 1e18) / price;
        totalRaised += amount;
        totalSold += tokens;
        positions[msg.sender].bought += tokens.toUint128();
        emit Purchased(msg.sender, privateRound, amount, tokens);

        if (referrer != address(0)) _creditReferral(referrer, tokens);
        usdc.safeTransferFrom(msg.sender, address(this), amount);
    }

    function _creditReferral(address referrer, uint256 tokens) private {
        if (referrer == msg.sender) revert SelfReferral();
        Position storage p = positions[referrer];
        if (p.bought == 0) revert ReferrerHasNotBought();
        // An empty pool means no bonus. It never blocks the purchase.
        uint256 bonus = Math.min((tokens * referralBps) / 10_000, referralPool - totalBonus);
        if (bonus == 0) return;
        totalBonus += bonus;
        p.bonus += bonus.toUint128();
        emit ReferralCredited(referrer, msg.sender, bonus);
    }

    /// A permit can be copied from the mempool and submitted first, which burns its nonce and makes
    /// this call fail. The allowance is there either way, so the allowance is what counts.
    function _usePermit(uint256 amount, Permit calldata p) private {
        try
            IERC20Permit(address(usdc)).permit(
                msg.sender,
                address(this),
                amount,
                p.deadline,
                p.v,
                p.r,
                p.s
            )
        {} catch {
            if (usdc.allowance(msg.sender, address(this)) < amount) revert PermitFailed();
        }
    }
}

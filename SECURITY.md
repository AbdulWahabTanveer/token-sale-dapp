# Security

These contracts haven't been audited. Don't put real money in them.

What the owner can do:

- Pause purchases, for as long as they like. That can make a sale miss its soft cap, and then everyone is refunded.
- After a successful sale, withdraw the proceeds and the unsold tokens to any address.
- After a failed sale, take the tokens back.
- Withdraw tokens sent to the contract by mistake, but only the part above `reserved()`.
- Hand ownership over in two steps. Renouncing is disabled, because it would strand the proceeds.

What the owner can't do: change a price, cap, date or the allowlist, withdraw USDC before the sale has succeeded, take tokens a buyer is owed, or block `finalize`, `claim` or `refund`.

The sale trusts its payment token to move exactly the amount it is told. A fee-on-transfer or rebasing token would break the accounting, so don't use one. USDC itself can be upgraded and can block addresses; this contract can't do anything about that.

The keys in use are Hardhat's published test accounts and belong on a local chain only.

To report a problem, use "Report a vulnerability" under this repo's Security tab.

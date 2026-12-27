# Decisions

## Buyers name the USDC amount, and tokens round down

`tokens = paid * 1e18 / price`, floored. I could have let buyers ask for a token amount and worked out the cost, but then the USDC side needs rounding, and refunds have to match it. This way the amount paid is exact and a refund is just that number again. The buyer loses less than one base unit of an 18-decimal token.

It also gives a safe upper bound for funding. Every purchase rounds down, so they can't add up to more than the hard cap divided by the cheaper price. `fund()` takes that amount plus the referral pool before anyone can buy.

A purchase over a cap reverts. It isn't trimmed to fit, because the buyer signed for a specific amount. The cost is that someone racing for the last bit of the hard cap can fail and have to try again; the error carries the amount that is left.

## Vesting counts from a date, and anyone can settle

Vesting starts at `publicEnd`, which is fixed at deployment. Starting it when `finalize()` is called would let whoever calls it choose the date. For the same reason `finalize()` has no owner check: an owner who disappears can't hold refunds or claims hostage.

The cliff counts towards the schedule. At 90 days out of 360, a quarter unlocks at once.

If a sale sells out early, buyers still wait for the original date. I accepted that so the schedule can be read before buying and never moves.

## Pause blocks buying and nothing else

If a problem turns up, the useful thing is to stop taking money. Pausing refunds or claims would only turn a bug into a lockup. The windows don't stretch to make up for a pause either, so a long one can sink the sale.

I left out a cancel button. It would open refunds sooner after an incident, but it also lets an owner back out of a sale that is going fine.

## A bad permit doesn't fail the purchase if the allowance is there

Anyone can copy a permit from the mempool and submit it first. The nonce is then used and `permit()` reverts, although the allowance is exactly what the buyer wanted. So the contract tries the permit, ignores a failure, and reverts with `PermitFailed` only if the allowance is too small.

The permit covers the exact amount. The web app falls back to a normal approval when the wallet is a contract or can't sign typed data.

## The referral pool is fixed

The bonus goes to the referrer, who must already have bought and can't be the buyer. That stops the lazy version of self-referral. A second wallet gets around it and I don't know an on-chain check that wouldn't.

So the pool is capped and deposited up front, and the worst case is a number you pick before the sale. When it is empty, purchases carry on without a bonus.

## The allowlist is fixed too

The Merkle root is immutable. An updatable root would be handy for late additions, but it would also let the owner drop someone in the middle of the round. If the list is wrong, deploy again before funding.

A leaf is `keccak256(keccak256(abi.encode(address, cap)))`, the format OpenZeppelin's `StandardMerkleTree` uses. With an address in the leaf the second hash isn't strictly needed, but sticking to the library's format means I don't have to argue about it.

## What testing changed

My first invariant tests passed on a contract with the hard cap check deleted. The random buyers rarely got near the cap, and hardly any run lasted long enough to reach a claim. I lowered the cap, mostly used small time steps with an occasional jump to the end, and stopped naming a referrer on half the purchases. Then I broke the contract in thirteen ways, one at a time, and checked that some test failed for each. One of those, an overstated `reserved()` after refunds, had got past everything until I added a check for it.

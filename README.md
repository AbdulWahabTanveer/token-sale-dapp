# token-sale-dapp

[![ci](https://github.com/AbdulWahabTanveer/token-sale-dapp/actions/workflows/ci.yml/badge.svg)](https://github.com/AbdulWahabTanveer/token-sale-dapp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A two-round token sale, from the contract to the wallet screen. Buyers pay in USDC. If the sale reaches its soft cap they claim tokens over a year; if it doesn't, they take back exactly what they paid.

This is a personal project. Halftide, the tide gauge network it sells tokens for, is fictional. The contracts haven't been audited and aren't deployed on any public network.

![The private round, 2,400 USDC short of its soft cap](docs/screenshots/desktop-private-round.png)

## Where to look first

[`reserved()` in TokenSale.sol](contracts/src/TokenSale.sol). It answers one question: how much of the contract's balance belongs to buyers, or might yet. The owner's only way to move money is `withdraw`, which sends the balance minus `reserved`. I wanted "the owner can't take what buyers are owed" to live in one place I could test hard, and [the invariant tests](contracts/test/TokenSale.invariants.t.sol) go after it with random purchases, refunds, claims and time jumps.

## Run it

You need Node 24 or newer.

```bash
npm ci
npm run demo
```

That starts a local chain on 8545, deploys and seeds the sale, and serves the app on http://127.0.0.1:3100. You don't need a wallet extension: "Connect wallet" offers accounts that the local chain signs for. The yellow section at the bottom of the page moves the chain's clock.

A quick way through both endings: connect "Buyer listed for 2,500 USDC", buy the maximum, press "Sale ends", settle, then "First tokens unlock" and claim. Restart, buy less than 2,400 instead, and you get the refund.

## How a sale runs

```mermaid
stateDiagram-v2
  [*] --> Active: deploy, then fund()
  Active --> Active: buyPrivate / buyPublic
  Active --> Successful: finalize(), soft cap met
  Active --> Failed: finalize(), soft cap missed
  Successful --> Successful: claim(), owner withdraws proceeds
  Failed --> Failed: refund(), owner takes the tokens back
```

`finalize()` is open to anyone once the last round ends or the hard cap fills. Pausing stops purchases and nothing else.

The private round checks a Merkle allowlist with a cap per buyer. Buying takes an approval, or a permit signature so it is one transaction. Referrers earn 3% from a fixed pool.

## Tests

```bash
npm test                             # Solidity unit, fuzz and invariant tests, then the web app's
npm run build && npm run test:e2e    # Chrome against a fresh local chain
npm run coverage -w contracts
```

The browser tests inject a wallet over EIP-6963 and check balances on the chain, not only on the screen.

## Sepolia

Edit [`contracts/allowlist.json`](contracts/allowlist.json), which holds Hardhat's public test accounts. Then, in `contracts/`:

```bash
npx hardhat keystore set SEPOLIA_RPC_URL
npx hardhat keystore set SEPOLIA_PRIVATE_KEY
npx hardhat run scripts/deploy.ts --network sepolia
```

I haven't run this one. Set `USDC_ADDRESS` to use an existing test USDC, otherwise it deploys the mock.

## Known gaps

- Nothing stops one person using several wallets in the public round, or referring their own second wallet. The fixed referral pool limits what that costs.
- The whole allowlist, caps included, is public in `deployment.json`.
- The app supports browser wallets only, with no WalletConnect.
- If USDC blocks a buyer's address, that buyer's refund stays stuck until the block is lifted.

The choices behind the contract are in [docs/decisions.md](docs/decisions.md), and what you'd have to trust the owner with is in [SECURITY.md](SECURITY.md).

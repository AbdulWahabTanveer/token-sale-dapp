// Deploys the token and the sale, funds it, and writes what the web app needs to know.
//   npx hardhat run scripts/deploy.ts --network localhost
//   USDC_ADDRESS=0x... npx hardhat run scripts/deploy.ts --network sepolia
// On the local chain it also makes a few purchases, so the sale doesn't start empty.
import { mkdir, readFile, writeFile } from "node:fs/promises";

import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { network } from "hardhat";
import { type Address, getAddress, isAddress, parseEther, parseUnits, zeroAddress } from "viem";

const DAY = 86_400n;
const usdcUnits = (amount: number | string) => parseUnits(String(amount), 6);

const { viem } = await network.getOrCreate();
const publicClient = await viem.getPublicClient();
const wallets = await viem.getWalletClients();
const owner = wallets[0]!;
const local = (await publicClient.getChainId()) === 31337;

const rows = JSON.parse(await readFile(new URL("../allowlist.json", import.meta.url), "utf8")) as [
  Address,
  number,
][];
const tree = StandardMerkleTree.of(
  rows.map(([address, cap]) => [getAddress(address), usdcUnits(cap)] as [Address, bigint]),
  ["address", "uint256"],
);

const token = await viem.deployContract("HalftideToken", [
  owner.account.address,
  parseEther("20000000"),
]);
const usdc = await viem.getContractAt("MockUSDC", await usdcAddress());

// The private round opens in the block the sale is deployed in, so the demo has something to buy.
const start = (await publicClient.getBlock()).timestamp;
const sale = await viem.deployContract("TokenSale", [
  {
    owner: owner.account.address,
    token: token.address,
    usdc: usdc.address,
    privateStart: start,
    privateEnd: start + 3n * DAY,
    publicStart: start + 4n * DAY,
    publicEnd: start + 11n * DAY,
    cliff: 90n * DAY,
    vesting: 360n * DAY,
    privatePrice: usdcUnits("0.08"),
    publicPrice: usdcUnits("0.10"),
    publicCap: usdcUnits(5_000),
    softCap: usdcUnits(120_000),
    hardCap: usdcUnits(250_000),
    allowlistRoot: tree.root as `0x${string}`,
    referralPool: parseEther("75000"),
    referralBps: 300n,
  },
]);
await confirm(token.write.approve([sale.address, await sale.read.tokensRequired()]));
await confirm(sale.write.fund());

if (local) await seed();

const allowlist = [...tree.entries()].map(([i, [address, cap]]) => ({
  address,
  cap: cap.toString(),
  proof: tree.getProof(i),
}));
// git doesn't keep the empty folder, so a fresh clone has no web/public.
const publicDir = new URL("../../web/public/", import.meta.url);
await mkdir(publicDir, { recursive: true });
await writeFile(
  new URL("deployment.json", publicDir),
  JSON.stringify(
    {
      chainId: await publicClient.getChainId(),
      sale: sale.address,
      token: token.address,
      usdc: usdc.address,
      allowlist,
    },
    null,
    2,
  ) + "\n",
);
console.log(`sale ${sale.address}\ntoken ${token.address}\nusdc ${usdc.address}`);

async function usdcAddress(): Promise<Address> {
  const existing = process.env.USDC_ADDRESS;
  if (!existing) return (await viem.deployContract("MockUSDC")).address;
  if (!isAddress(existing)) throw new Error(`USDC_ADDRESS is not an address: ${existing}`);
  return existing;
}

async function confirm(hash: Promise<`0x${string}`>) {
  const receipt = await publicClient.waitForTransactionReceipt({ hash: await hash });
  if (receipt.status !== "success") throw new Error(`${receipt.transactionHash} reverted`);
}

/// Leaves the sale 2,400 USDC short of its soft cap: one buyer with a 2,500 allowance decides it.
async function seed() {
  const purchases = [
    [4, 52_600],
    [5, 41_000],
    [6, 24_000],
  ] as const;
  for (const [i, amount] of purchases) {
    const account = wallets[i]!.account;
    const [, cap] = [...tree.entries()].find(([, [a]]) => a === getAddress(account.address))![1];
    const value = usdcUnits(amount);
    await confirm(usdc.write.mint([account.address, value]));
    await confirm(usdc.write.approve([sale.address, value], { account }));
    await confirm(
      sale.write.buyPrivate(
        [value, cap, tree.getProof([account.address, cap]) as `0x${string}`[], zeroAddress],
        { account },
      ),
    );
  }
  for (const i of [1, 2, 3]) {
    await confirm(usdc.write.mint([wallets[i]!.account.address, usdcUnits(20_000)]));
  }
}

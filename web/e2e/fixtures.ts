import { readFile } from "node:fs/promises";
import { type Page, test as base } from "@playwright/test";
import { type Address, createTestClient, http, publicActions, walletActions } from "viem";
import { hardhat } from "viem/chains";

/// The node holds the keys for these, so the test wallet never needs one.
export const accounts = {
  owner: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
  listed: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
  notListed: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
} as const;

export const chain = createTestClient({
  chain: hardhat,
  mode: "hardhat",
  transport: http("http://127.0.0.1:8545"),
})
  .extend(publicActions)
  .extend(walletActions);

export async function deployment() {
  const file = await readFile(new URL("../public/deployment.json", import.meta.url), "utf8");
  return JSON.parse(file) as {
    sale: Address;
    token: Address;
    usdc: Address;
    allowlist: { address: Address; cap: string; proof: `0x${string}`[] }[];
  };
}

/// An EIP-1193 provider announced over EIP-6963, the way a real extension arrives. It forwards to
/// the node, and `window.testWallet` lets a test decline a request.
function installWallet({ account, chainId }: { account: string; chainId: string }) {
  const listeners: Record<string, ((value: unknown) => void)[]> = {};
  const wallet = { declineNext: false };
  let connected = false;
  const needsApproval = ["eth_sendTransaction", "eth_signTypedData_v4"];

  const provider = {
    on: (event: string, listener: (value: unknown) => void) =>
      (listeners[event] ??= []).push(listener),
    removeListener: (event: string, listener: (value: unknown) => void) => {
      listeners[event] = (listeners[event] ?? []).filter((x) => x !== listener);
    },
    async request({ method, params }: { method: string; params?: { chainId: string }[] }) {
      if (method === "eth_requestAccounts") connected = true;
      if (method === "eth_requestAccounts" || method === "eth_accounts") {
        return connected ? [account] : [];
      }
      if (method === "eth_chainId") return chainId;
      if (method === "wallet_switchEthereumChain") {
        chainId = params![0]!.chainId;
        listeners.chainChanged?.forEach((listener) => listener(chainId));
        return null;
      }
      if (needsApproval.includes(method) && wallet.declineNext) {
        wallet.declineNext = false;
        throw Object.assign(new Error("User rejected the request."), { code: 4001 });
      }
      const res = await fetch("http://127.0.0.1:8545", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      const { result, error } = await res.json();
      if (error) throw Object.assign(new Error(error.message), error);
      return result;
    },
  };

  const detail = Object.freeze({
    info: {
      uuid: "6f0c5d7e-0000-4000-8000-000000000001",
      name: "Test Wallet",
      icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>",
      rdns: "test.wallet",
    },
    provider,
  });
  const announce = () =>
    window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail }));
  window.addEventListener("eip6963:requestProvider", announce);
  announce();
  Object.assign(window, { testWallet: wallet });
}

export async function openWith(page: Page, account: Address, { path = "/", chainId = 31337 } = {}) {
  await page.addInitScript(installWallet, { account, chainId: `0x${chainId.toString(16)}` });
  await page.goto(path);
  await page.getByRole("banner").getByRole("button", { name: "Connect wallet" }).click();
  await page.getByRole("button", { name: "Test Wallet" }).click();
}

export const declineNext = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { testWallet: { declineNext: boolean } }).testWallet.declineNext = true;
  });

export const test = base.extend<{ rewind: undefined }>({
  rewind: [
    async ({}, use) => {
      const id = await chain.snapshot();
      await use(undefined);
      await chain.revert({ id });
    },
    { auto: true },
  ],
});

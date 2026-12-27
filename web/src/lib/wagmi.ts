import { type Address } from "viem";
import { createConfig, createConnector, http, injected, mock } from "wagmi";
import { hardhat, sepolia } from "wagmi/chains";

/// Accounts the Hardhat node keeps unlocked. It signs for them itself, so there are no keys here.
const demoAccounts: { address: Address; name: string }[] = [
  { address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", name: "Buyer listed for 2,500 USDC" },
  { address: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC", name: "Buyer listed for 10,000 USDC" },
  { address: "0x90F79bf6EB2c4f870365E785982E1f101E93b906", name: "Buyer who isn't listed" },
  { address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", name: "Owner of the sale" },
];

export const config = createConfig({
  // The demo connectors talk to the first chain in this list.
  chains: [{ ...hardhat, name: "Local chain" }, sepolia],
  transports: {
    [hardhat.id]: http("http://127.0.0.1:8545", { batch: true }),
    [sepolia.id]: http(process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL, { batch: true }),
  },
  connectors: [
    injected(),
    ...demoAccounts.map(({ address, name }) =>
      createConnector((c) => ({
        ...mock({ accounts: [address] })(c),
        id: `demo-${address}`,
        name,
      })),
    ),
  ],
  pollingInterval: 2_000,
  ssr: true,
});

declare module "wagmi" {
  interface Register {
    config: typeof config;
  }
}

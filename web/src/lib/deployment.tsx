"use client";

import { useQuery } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext } from "react";
import { type Address, type Hex, isAddressEqual } from "viem";

type Deployment = {
  chainId: 31337 | 11155111;
  sale: Address;
  token: Address;
  usdc: Address;
  allowlist: { address: Address; cap: string; proof: Hex[] }[];
};

const Context = createContext<Deployment | null>(null);

export function DeploymentProvider({ children }: { children: ReactNode }) {
  // Fetched rather than imported, so a new deployment doesn't need a new build.
  const { data, isPending } = useQuery({
    queryKey: ["deployment"],
    staleTime: Infinity,
    retry: false,
    queryFn: async (): Promise<Deployment> => {
      const res = await fetch("/deployment.json", { cache: "no-store" });
      if (!res.ok) throw new Error(`deployment.json: ${res.status}`);
      return res.json();
    },
  });

  if (isPending) return <main className="notice">Loading the sale…</main>;
  if (!data) {
    return (
      <main className="notice">
        <h1>No sale deployed yet</h1>
        <p>
          Run <code>npm run demo</code> in the repo root. It starts a local chain and deploys one.
        </p>
      </main>
    );
  }
  return <Context value={data}>{children}</Context>;
}

export function useDeployment() {
  const deployment = useContext(Context);
  if (!deployment) throw new Error("useDeployment needs a DeploymentProvider");
  return deployment;
}

export function allowlistEntry({ allowlist }: Deployment, account?: Address) {
  const entry = account && allowlist.find((x) => isAddressEqual(x.address, account));
  return entry && { cap: BigInt(entry.cap), proof: entry.proof };
}

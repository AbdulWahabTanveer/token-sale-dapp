"use client";

import type { ReactNode } from "react";
import { useConfig, useConnection, useSwitchChain } from "wagmi";
import { useDeployment } from "@/lib/deployment";
import { explain, wasRejected } from "@/lib/errors";

/// Shows its children only to a wallet that is connected to the sale's network.
export function NetworkGate({
  connectFirst,
  children,
}: {
  connectFirst: ReactNode;
  children: ReactNode;
}) {
  const { chainId } = useDeployment();
  const { chains } = useConfig();
  const connection = useConnection();
  const { mutate: switchChain, isPending, error } = useSwitchChain();

  if (!connection.address) return connectFirst;
  if (connection.chainId === chainId) return children;
  const name = chains.find((c) => c.id === chainId)?.name;
  return (
    <div className="wrong-network">
      <p>Your wallet is on another network. This sale is on {name}.</p>
      <button type="button" disabled={isPending} onClick={() => switchChain({ chainId })}>
        Switch to {name}
      </button>
      {error && (
        <p role="alert" className="problem">
          {wasRejected(error) ? "You declined the switch in your wallet." : explain(error)}
        </p>
      )}
    </div>
  );
}

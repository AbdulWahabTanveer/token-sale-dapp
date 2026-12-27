"use client";

import { useRef } from "react";
import {
  type Connector,
  ProviderNotFoundError,
  useConnect,
  useConnection,
  useConnectors,
  useDisconnect,
} from "wagmi";
import { hardhat } from "wagmi/chains";
import { useDeployment } from "@/lib/deployment";
import { explain, wasRejected } from "@/lib/errors";
import { short } from "@/lib/format";

export function Wallet() {
  const { address, connector } = useConnection();
  const { mutate: disconnect } = useDisconnect();
  if (!address) return <ConnectButton />;
  return (
    <div className="wallet">
      <span className="wallet-name">{connector?.name}</span>
      <code>{short(address)}</code>
      <button type="button" className="plain" onClick={() => disconnect({})}>
        Disconnect
      </button>
    </div>
  );
}

export function ConnectButton() {
  const dialog = useRef<HTMLDialogElement>(null);
  const { chainId } = useDeployment();
  const {
    mutate: connect,
    isPending,
    error,
    reset,
  } = useConnect({
    mutation: { onSuccess: () => dialog.current?.close() },
  });
  const connectors = useConnectors();

  const demos = connectors.filter((c) => c.id.startsWith("demo-"));
  const announced = connectors.filter((c) => c.type === "injected" && c.id !== "injected");
  // The bare window.ethereum connector is only for wallets that don't announce themselves.
  const wallets = announced.length ? announced : connectors.filter((c) => c.id === "injected");

  const option = (c: Connector) => (
    <li key={c.uid}>
      <button
        type="button"
        disabled={isPending}
        // Connect on whatever chain the wallet is on. The page asks to switch when it matters.
        onClick={() => connect({ connector: c })}
      >
        {c.icon && (
          // eslint-disable-next-line @next/next/no-img-element -- a data: URI from the wallet
          <img src={c.icon} alt="" width={24} height={24} />
        )}
        {c.id === "injected" ? "Browser wallet" : c.name}
      </button>
    </li>
  );

  return (
    <>
      <button
        type="button"
        className="connect"
        onClick={() => {
          reset();
          dialog.current?.showModal();
        }}
      >
        Connect wallet
      </button>
      <dialog ref={dialog} aria-label="Connect a wallet" className="connect-dialog">
        <h2>Connect a wallet</h2>
        <ul>{wallets.map(option)}</ul>
        {error && (
          <p role="alert" className="problem">
            {wasRejected(error)
              ? "You closed the request in your wallet."
              : error instanceof ProviderNotFoundError
                ? "No wallet extension found in this browser."
                : explain(error)}
          </p>
        )}
        {chainId === hardhat.id && (
          <>
            <h3>Or use a demo account</h3>
            <p>The local chain signs for these, so you don&apos;t need an extension.</p>
            <ul>{demos.map(option)}</ul>
          </>
        )}
        <form method="dialog">
          <button className="plain">Close</button>
        </form>
      </dialog>
    </>
  );
}

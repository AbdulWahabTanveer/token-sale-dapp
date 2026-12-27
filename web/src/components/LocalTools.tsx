"use client";

import { parseUnits } from "viem";
import { useConnection, usePublicClient } from "wagmi";
import { hardhat } from "wagmi/chains";
import { erc20Abi } from "@/abi";
import { useDeployment } from "@/lib/deployment";
import { when } from "@/lib/format";
import type { Sale } from "@/lib/useSale";
import { useTx } from "@/lib/useTx";
import { TxStatus } from "./TxStatus";

/// Moving the clock and minting test money, so the whole sale can be walked through in minutes.
export function LocalTools({ sale }: { sale: Sale }) {
  const { chainId, usdc } = useDeployment();
  const { address: account, chainId: walletChain } = useConnection();
  const client = usePublicClient({ chainId: hardhat.id });
  const tx = useTx();
  if (chainId !== hardhat.id) return null;

  const { publicStart, publicEnd, cliff, vesting } = sale.terms;
  const stops: [string, bigint][] = [
    ["Public round opens", publicStart],
    ["Sale ends", publicEnd],
    ["First tokens unlock", publicEnd + cliff],
    ["Halfway through", publicEnd + vesting / 2n],
    ["Everything unlocked", publicEnd + vesting],
  ];

  const jump = (to: bigint) =>
    tx.run(async () => {
      const request = client.request as (args: { method: string; params?: unknown[] }) => unknown;
      await request({ method: "evm_setNextBlockTimestamp", params: [Number(to)] });
      await request({ method: "evm_mine" });
    });

  return (
    <section className="tools" aria-labelledby="tools-title">
      <h2 id="tools-title">Local chain tools</h2>
      <p>
        You only see this on a local chain. Its clock says{" "}
        <strong>{when(BigInt(Math.floor(sale.now)))}</strong> and can only go forward.
      </p>
      <div className="row">
        {stops.map(([name, at]) => (
          <button
            key={name}
            type="button"
            className="plain"
            disabled={tx.busy || sale.now >= at}
            onClick={() => jump(at)}
          >
            {name}
          </button>
        ))}
        {account && walletChain === chainId && (
          <button
            type="button"
            className="plain"
            disabled={tx.busy}
            onClick={() =>
              tx.run(() =>
                tx.send({
                  label: "Mint 10,000 test USDC",
                  address: usdc,
                  abi: erc20Abi,
                  functionName: "mint",
                  args: [account, parseUnits("10000", 6)],
                }),
              )
            }
          >
            Get 10,000 test USDC
          </button>
        )}
      </div>
      <TxStatus state={tx.state} />
    </section>
  );
}

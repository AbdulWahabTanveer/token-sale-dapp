"use client";

import { useConnection, useReadContract } from "wagmi";
import { zeroAddress } from "viem";
import { saleAbi } from "@/abi";
import { useDeployment } from "@/lib/deployment";
import { days, htd, usdc, when } from "@/lib/format";
import { type Sale, usePosition } from "@/lib/useSale";
import { useTx } from "@/lib/useTx";
import { NetworkGate } from "./NetworkGate";
import { ReferralLink } from "./ReferralLink";
import { TxStatus } from "./TxStatus";
import { VestingChart } from "./VestingChart";

export function Position({ sale }: { sale: Sale }) {
  return (
    <section className="position" aria-labelledby="position-title">
      <div>
        <h2 id="position-title">Your tokens</h2>
        <NetworkGate connectFirst={<p>Connect the wallet you bought with to see what it holds.</p>}>
          <Holdings sale={sale} />
        </NetworkGate>
      </div>
      <VestingChart
        terms={sale.terms}
        now={sale.now}
        softCapMet={sale.totalRaised >= sale.terms.softCap}
        failed={sale.phase === "failed"}
      />
    </section>
  );
}

function Holdings({ sale }: { sale: Sale }) {
  const { phase, terms, now } = sale;
  const { chainId, sale: address } = useDeployment();
  const { address: account } = useConnection();
  const position = usePosition(account);
  const { data: claimable = 0n } = useReadContract({
    address,
    abi: saleAbi,
    functionName: "claimable",
    args: [account ?? zeroAddress],
    chainId,
    query: { refetchInterval: 4_000 },
  });
  const tx = useTx();
  if (!position) return <p>Checking your account…</p>;

  const contract = { address, abi: saleAbi, args: [] } as const;
  const paid = position.paidPrivate + position.paidPublic;
  const total = position.bought + position.bonus;
  const cliffAt = terms.publicEnd + terms.cliff;
  // Reads from the last block, so just after a jump in time this can lag behind `now`.
  const canClaim = phase === "successful" && claimable > 0n;

  return (
    <>
      {total === 0n ? (
        <p>
          {phase === "failed"
            ? "This account has nothing left to refund."
            : "This account hasn't bought anything."}
        </p>
      ) : (
        <dl className="holdings">
          <div>
            <dt>Bought</dt>
            <dd data-testid="bought">{htd(position.bought)} HTD</dd>
          </div>
          {position.bonus > 0n && (
            <div>
              <dt>From referrals</dt>
              <dd>{htd(position.bonus)} HTD</dd>
            </div>
          )}
          <div>
            <dt>Paid</dt>
            <dd>{usdc(paid)} USDC</dd>
          </div>
          {phase === "successful" && (
            <>
              <div>
                <dt>Ready to claim</dt>
                <dd data-testid="claimable">{htd(claimable)} HTD</dd>
              </div>
              <div>
                <dt>Claimed</dt>
                <dd data-testid="claimed">{htd(position.claimed)} HTD</dd>
              </div>
            </>
          )}
        </dl>
      )}

      {phase === "ended" && (
        <>
          <p>
            Someone has to settle the sale before claims or refunds open. Anyone can, including you.
          </p>
          <button
            type="button"
            disabled={tx.busy}
            onClick={() =>
              tx.run(() => tx.send({ ...contract, label: "Settle", functionName: "finalize" }))
            }
          >
            Settle the sale
          </button>
        </>
      )}
      {phase === "failed" && paid > 0n && (
        <button
          type="button"
          disabled={tx.busy}
          onClick={() =>
            tx.run(() => tx.send({ ...contract, label: "Refund", functionName: "refund" }))
          }
        >
          Refund {usdc(paid)} USDC
        </button>
      )}
      {phase === "successful" && total > 0n && (
        <>
          {now < cliffAt && (
            <p>
              The first {days(terms.cliff)} unlock together on {when(cliffAt)}.
            </p>
          )}
          <button
            type="button"
            disabled={tx.busy || !canClaim}
            onClick={() =>
              tx.run(() => tx.send({ ...contract, label: "Claim", functionName: "claim" }))
            }
          >
            Claim {htd(claimable)} HTD
          </button>
        </>
      )}
      <TxStatus state={tx.state} />

      {(phase === "private" || phase === "between" || phase === "public") &&
        account &&
        position.bought > 0n && <ReferralLink account={account} terms={terms} />}
    </>
  );
}

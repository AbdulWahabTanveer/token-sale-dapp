"use client";

import { type FormEvent, useState } from "react";
import { formatUnits, isAddress, isAddressEqual, zeroAddress } from "viem";
import { useConnection, useReadContract } from "wagmi";
import { useSearchParams } from "next/navigation";
import { erc20Abi } from "@/abi";
import { allowlistEntry, useDeployment } from "@/lib/deployment";
import { overBuyerCap, overHardCap } from "@/lib/errors";
import { htd, parseUsdc, price, short, usdc, when } from "@/lib/format";
import { useBuy } from "@/lib/useBuy";
import { type Sale, usePosition } from "@/lib/useSale";
import { useTx } from "@/lib/useTx";
import { NetworkGate } from "./NetworkGate";
import { TxStatus } from "./TxStatus";
import { ConnectButton } from "./Wallet";

export function BuyPanel({ sale }: { sale: Sale }) {
  const { phase, terms } = sale;
  const open = phase === "private" || phase === "public";
  return (
    <section className="panel" aria-labelledby="buy-title">
      <h2 id="buy-title">{open ? `Buy in the ${phase} round` : "Buying is closed"}</h2>
      {open ? (
        <NetworkGate
          connectFirst={
            <>
              <p>Connect a wallet to see how much you can buy.</p>
              <ConnectButton />
            </>
          }
        >
          <BuyForm sale={sale} round={phase} />
        </NetworkGate>
      ) : phase === "between" || phase === "upcoming" ? (
        <p>
          The {phase === "between" ? "public" : "private"} round opens on{" "}
          {when(phase === "between" ? terms.publicStart : terms.privateStart)}.
        </p>
      ) : phase === "unfunded" ? (
        <p>The owner still has to deposit the tokens for sale.</p>
      ) : (
        <p>Your purchase, if you made one, is below.</p>
      )}
    </section>
  );
}

function BuyForm({ sale, round }: { sale: Sale; round: "private" | "public" }) {
  const { terms, now, paused } = sale;
  const deployment = useDeployment();
  const { address: account } = useConnection();
  const position = usePosition(account);
  const referral = useReferrer();
  const { data: balance } = useReadContract({
    address: deployment.usdc,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [account ?? zeroAddress],
    chainId: deployment.chainId,
    query: { refetchInterval: 4_000 },
  });
  const tx = useTx();
  const buy = useBuy(tx);
  const [text, setText] = useState("");
  const [tried, setTried] = useState(false);
  const [separateApproval, setSeparateApproval] = useState(false);

  if (!position || balance === undefined) return <p>Checking your account…</p>;

  const cap = round === "private" ? allowlistEntry(deployment, account)?.cap : terms.publicCap;
  if (cap === undefined) {
    return (
      <p>
        This account isn&apos;t on the private round&apos;s allowlist. The public round opens to
        everyone on {when(terms.publicStart)}.
      </p>
    );
  }

  const left = cap - (round === "private" ? position.paidPrivate : position.paidPublic);
  const hardCapLeft = terms.hardCap - sale.totalRaised;
  const max = [left, hardCapLeft, balance].reduce((a, b) => (a < b ? a : b));
  const unitPrice = round === "private" ? terms.privatePrice : terms.publicPrice;
  const amount = parseUsdc(text);

  let problem: string | undefined;
  if ((text || tried) && !amount) problem = "Enter an amount in USDC, with at most six decimals.";
  else if (amount && amount > left) problem = overBuyerCap(left);
  else if (amount && amount > hardCapLeft) problem = overHardCap(hardCapLeft);
  else if (amount && amount > balance) problem = `This account holds ${usdc(balance)} USDC.`;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (!amount || problem) return;
    const bought = await buy({
      amount,
      round,
      referrer: referral.address,
      now,
      separateApproval,
    });
    if (bought) {
      setText("");
      setTried(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <dl className="allowance">
        <div>
          <dt>You can still pay</dt>
          <dd data-testid="left">{usdc(left)} USDC</dd>
        </div>
        <div>
          <dt>Price</dt>
          <dd>{price(unitPrice)} USDC per HTD</dd>
        </div>
        <div>
          <dt>In your wallet</dt>
          <dd>{usdc(balance)} USDC</dd>
        </div>
      </dl>

      {left === 0n ? (
        <p>{overBuyerCap(left)}</p>
      ) : (
        <>
          <label htmlFor="amount">You pay, in USDC</label>
          <div className="amount">
            <input
              id="amount"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={text}
              disabled={tx.busy}
              aria-invalid={problem ? true : undefined}
              aria-describedby="amount-help"
              onChange={(e) => {
                setText(e.target.value);
                tx.reset();
              }}
            />
            <button
              type="button"
              className="plain"
              disabled={tx.busy}
              onClick={() => setText(formatUnits(max, 6))}
            >
              Use maximum
            </button>
          </div>
          <p id="amount-help" className={problem ? "problem" : "receive"} aria-live="polite">
            {problem ??
              (amount
                ? `You get ${htd((amount * 10n ** 18n) / unitPrice)} HTD, released over ${terms.vesting / 86_400n} days.`
                : "You get HTD, released over time once the sale succeeds.")}
          </p>

          {referral.note && <p className="referral-note">{referral.note}</p>}

          <button type="submit" disabled={tx.busy || paused}>
            {paused ? "Buying is paused" : tx.busy ? "Working…" : "Buy HTD"}
          </button>
          <label className="check">
            <input
              type="checkbox"
              checked={separateApproval}
              disabled={tx.busy}
              onChange={(e) => setSeparateApproval(e.target.checked)}
            />
            Approve USDC in its own transaction instead of with a signature
          </label>
        </>
      )}
      <TxStatus state={tx.state} />
    </form>
  );
}

/// The contract rejects a purchase with a bad referrer, so check the link before it gets there.
function useReferrer() {
  const ref = useSearchParams().get("ref");
  const { address: account } = useConnection();
  const candidate = ref && isAddress(ref) ? ref : undefined;
  const position = usePosition(candidate);

  if (!ref) return { address: zeroAddress };
  if (!candidate)
    return { address: zeroAddress, note: "The referral link is broken, so it won't count." };
  if (account && isAddressEqual(candidate, account)) {
    return { address: zeroAddress, note: "That's your own referral link, so it won't count." };
  }
  if (!position) return { address: zeroAddress, note: "Checking the referral link…" };
  if (position.bought === 0n) {
    return {
      address: zeroAddress,
      note: `${short(candidate)} hasn't bought in this sale, so the referral won't count.`,
    };
  }
  return { address: candidate, note: `Referred by ${short(candidate)}.` };
}

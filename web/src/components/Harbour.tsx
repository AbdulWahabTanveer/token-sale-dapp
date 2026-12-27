import type { CSSProperties } from "react";
import { usdc, timeLeft } from "@/lib/format";
import type { Phase } from "@/lib/phase";
import type { Sale } from "@/lib/useSale";

function headline(phase: Phase, { terms, now, paused }: Sale) {
  const until = (at: bigint) => timeLeft(Number(at) - now);
  if (paused && (phase === "private" || phase === "public")) return "Buying is paused";
  switch (phase) {
    case "unfunded":
      return "Waiting for the sale contract to be funded";
    case "upcoming":
      return `Private round opens in ${until(terms.privateStart)}`;
    case "private":
      return `Private round closes in ${until(terms.privateEnd)}`;
    case "between":
      return `Public round opens in ${until(terms.publicStart)}`;
    case "public":
      return `Public round closes in ${until(terms.publicEnd)}`;
    case "ended":
      return "The sale is over and waiting to be settled";
    case "successful":
      return "The sale met its soft cap";
    case "failed":
      return "The sale missed its soft cap. Refunds are open";
  }
}

/// The sale as a tide staff: the water stands at the amount raised, and the soft cap is the line it
/// has to reach.
export function Harbour({ sale }: { sale: Sale }) {
  const { totalRaised, terms, phase } = sale;
  const { softCap, hardCap } = terms;
  const softCapMet = totalRaised >= softCap;
  const share = (x: bigint) => Number((x * 10_000n) / hardCap) / 100;
  // Kept out of the JSX: jsx-a11y crashes on bigint literals inside aria attributes.
  const whole = (x: bigint) => Number(x / 1_000_000n);
  const marks = Array.from({ length: 11 }, (_, i) => (hardCap / 10n) * BigInt(i));

  return (
    <section
      className="harbour"
      aria-label="Sale progress"
      style={{ "--level": share(totalRaised), "--soft": share(softCap) } as CSSProperties}
    >
      <div className="water" aria-hidden="true" />
      <div className="intro">
        <h1>Help decide where the next tide gauge goes</h1>
        <p>
          Halftide is a made-up network of tide gauges run by the harbours that read them. HTD pays
          for live readings and counts as a vote on new sites.
        </p>
        <p className="countdown">{headline(phase, sale)}</p>
      </div>
      <div
        className="staff"
        role="progressbar"
        aria-label="Raised so far"
        aria-valuemin={0}
        aria-valuemax={whole(hardCap)}
        aria-valuenow={whole(totalRaised)}
        aria-valuetext={`${usdc(totalRaised)} of ${usdc(hardCap)} USDC, soft cap ${usdc(softCap)}`}
      >
        {marks.map((mark) => (
          <span key={mark} className="mark" style={{ bottom: `${share(mark)}%` }}>
            {whole(mark) / 1000}
          </span>
        ))}
        <span className="unit">USDC, 000s</span>
        <span className="soft-cap">Soft cap {usdc(softCap)}</span>
      </div>
      <dl className="figures">
        <div className="raised">
          <dt>USDC raised</dt>
          <dd data-testid="raised">{usdc(totalRaised)}</dd>
        </div>
        <div>
          <dt>{softCapMet ? "past the soft cap" : "to the soft cap"}</dt>
          <dd>{usdc(softCapMet ? totalRaised - softCap : softCap - totalRaised)}</dd>
        </div>
        <div>
          <dt>to the hard cap</dt>
          <dd>{usdc(hardCap - totalRaised)}</dd>
        </div>
      </dl>
    </section>
  );
}

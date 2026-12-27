import { days, when } from "@/lib/format";
import type { Terms } from "@/lib/phase";

const W = 600;
const H = 256;
const left = 44;
const bottom = 220;
const top = 24;

export function VestingChart({
  terms,
  now,
  softCapMet,
  failed,
}: {
  terms: Terms;
  now: number;
  softCapMet: boolean;
  failed: boolean;
}) {
  const { publicEnd, cliff, vesting } = terms;
  const share = (seconds: number) => Math.min(Math.max(seconds / Number(vesting), 0), 1);
  const x = (part: number) => left + part * (W - left - 16);
  const y = (part: number) => bottom - part * (bottom - top);
  const atCliff = share(Number(cliff));
  const elapsed = share(now - Number(publicEnd));
  const line = `M${x(0)} ${y(0)}H${x(atCliff)}V${y(atCliff)}L${x(1)} ${y(1)}`;
  const released = elapsed >= atCliff ? elapsed : 0;

  return (
    <figure className="vesting" data-failed={failed || undefined}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby="vesting-caption">
        {[0, 0.25, 0.5, 0.75, 1].map((part) => (
          <g key={part}>
            <line className="grid" x1={x(0)} x2={x(1)} y1={y(part)} y2={y(part)} />
            <text x={left - 8} y={y(part) + 4} textAnchor="end">
              {part * 100}%
            </text>
          </g>
        ))}
        {released > 0 && (
          <path
            className="released"
            d={`M${x(atCliff)} ${y(0)}V${y(atCliff)}L${x(released)} ${y(released)}V${y(0)}Z`}
          />
        )}
        <path className="schedule" d={line} />
        <text x={x(0)} y={bottom + 24}>
          Sale ends
        </text>
        <text x={x(atCliff)} y={bottom + 24}>
          {days(cliff)}
        </text>
        <text x={x(1)} y={bottom + 24} textAnchor="end">
          {days(vesting)}
        </text>
        {elapsed > 0 && !failed && (
          <g className="today">
            <line x1={x(elapsed)} x2={x(elapsed)} y1={top - 8} y2={bottom} />
            <text
              x={x(elapsed) + (elapsed > 0.85 ? -6 : 6)}
              y={top - 10}
              textAnchor={elapsed > 0.85 ? "end" : "start"}
            >
              Now
            </text>
          </g>
        )}
      </svg>
      <figcaption id="vesting-caption">
        {failed
          ? "The sale missed its soft cap, so no tokens will be released."
          : `${softCapMet ? "Nothing" : "If the soft cap is met, nothing"} unlocks until ${when(publicEnd + cliff)}. That day ${Math.round(atCliff * 100)}% unlocks at once, and the rest follows evenly until ${when(publicEnd + vesting)}.`}
      </figcaption>
    </figure>
  );
}

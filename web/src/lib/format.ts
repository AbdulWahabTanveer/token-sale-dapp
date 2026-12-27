import { formatUnits, parseUnits } from "viem";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, roundingMode: "floor" });
const date = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

/// Rounded down, so nobody is shown more than they have.
export const usdc = (units: bigint) => number.format(formatUnits(units, 6) as `${number}`);
export const htd = (units: bigint) => number.format(formatUnits(units, 18) as `${number}`);

export const price = (units: bigint) => Number(formatUnits(units, 6)).toFixed(2);
export const when = (seconds: bigint) => `${date.format(Number(seconds) * 1000)} UTC`;
export const days = (seconds: bigint) => `${seconds / 86_400n} days`;
export const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

export function timeLeft(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const [d, h, m] = [
    Math.floor(s / 86_400),
    Math.floor((s % 86_400) / 3600),
    Math.floor((s % 3600) / 60),
  ];
  if (d > 0) return `${d}d ${h}h ${m}m`;
  return h > 0 ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
}

/// What someone typed, as stablecoin units. Undefined unless it is an exact positive amount:
/// parseUnits would quietly round a seventh decimal.
export function parseUsdc(text: string) {
  const clean = text.trim().replaceAll(",", "");
  if (!/^\d{1,15}(\.\d{0,6})?$/.test(clean)) return undefined;
  const units = parseUnits(clean, 6);
  return units > 0n ? units : undefined;
}

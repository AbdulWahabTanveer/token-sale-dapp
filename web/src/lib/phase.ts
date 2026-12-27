export type Terms = {
  privateStart: bigint;
  privateEnd: bigint;
  publicStart: bigint;
  publicEnd: bigint;
  cliff: bigint;
  vesting: bigint;
  privatePrice: bigint;
  publicPrice: bigint;
  publicCap: bigint;
  softCap: bigint;
  hardCap: bigint;
  referralPool: bigint;
  referralBps: bigint;
};

export type Phase =
  "unfunded" | "upcoming" | "private" | "between" | "public" | "ended" | "successful" | "failed";

/// No more purchases can come in, whether or not anyone has settled yet.
export const isOver = (phase: Phase) =>
  phase === "ended" || phase === "successful" || phase === "failed";

/// `now` is chain time in seconds. "ended" means over but not finalized.
export function phaseOf(
  terms: Terms,
  sale: { status: number; funded: boolean; totalRaised: bigint },
  now: number,
): Phase {
  if (sale.status === 1) return "successful";
  if (sale.status === 2) return "failed";
  if (now >= terms.publicEnd || sale.totalRaised >= terms.hardCap) return "ended";
  if (!sale.funded) return "unfunded";
  if (now < terms.privateStart) return "upcoming";
  if (now < terms.privateEnd) return "private";
  return now < terms.publicStart ? "between" : "public";
}

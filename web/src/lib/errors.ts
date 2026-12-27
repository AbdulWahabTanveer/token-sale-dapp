import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError } from "viem";
import type { saleAbi } from "@/abi";
import { usdc } from "./format";

type ErrorName = Extract<(typeof saleAbi)[number], { type: "error" }>["name"];

export const overBuyerCap = (left: bigint) =>
  left > 0n
    ? `That is over your limit for this round. You can still pay ${usdc(left)} USDC.`
    : "You have used your whole limit for this round.";

export const overHardCap = (left: bigint) =>
  left > 0n
    ? `Only ${usdc(left)} USDC is left before the hard cap. Try that amount or less.`
    : "The sale has reached its hard cap.";

const reasons: { [name in ErrorName]?: (args: readonly unknown[]) => string } = {
  BuyerCapExceeded: ([left]) => overBuyerCap(left as bigint),
  HardCapExceeded: ([left]) => overHardCap(left as bigint),
  RoundClosed: () => "This round isn't open right now.",
  NotOnAllowlist: () => "This account isn't on the private round's allowlist.",
  NotFunded: () => "The sale contract hasn't received its tokens yet.",
  EnforcedPause: () => "Buying is paused.",
  ExpectedPause: () => "Buying isn't paused.",
  SelfReferral: () => "You can't refer yourself.",
  ReferrerHasNotBought: () => "The person who referred you hasn't bought in this sale.",
  PermitFailed: () => "The token refused the signed approval. Try the separate approval instead.",
  ERC20InsufficientBalance: () => "There isn't enough USDC in this account.",
  ERC20InsufficientAllowance: () => "The approval is smaller than the amount you're paying.",
  SaleStillOpen: () => "The sale hasn't ended yet.",
  AlreadyFinalized: () => "The sale has already been settled.",
  NothingToClaim: () => "Nothing has unlocked since your last claim.",
  NothingToRefund: () => "There is nothing to refund for this account.",
  NothingToWithdraw: () => "There is nothing to withdraw yet.",
  OwnableUnauthorizedAccount: () => "Only the owner of the sale can do that.",
};

export function wasRejected(error: unknown) {
  return error instanceof BaseError && !!error.walk((e) => e instanceof UserRejectedRequestError);
}

export function explain(error: unknown) {
  if (!(error instanceof BaseError)) return error instanceof Error ? error.message : String(error);
  const revert = error.walk((e) => e instanceof ContractFunctionRevertedError);
  if (revert instanceof ContractFunctionRevertedError && revert.data) {
    const { errorName, args = [] } = revert.data;
    return (
      reasons[errorName as ErrorName]?.(args) ?? `The contract refused this call (${errorName}).`
    );
  }
  return error.shortMessage;
}

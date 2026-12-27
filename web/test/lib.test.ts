import {
  BaseError,
  ContractFunctionRevertedError,
  encodeErrorResult,
  UserRejectedRequestError,
} from "viem";
import { describe, expect, it, test } from "vitest";
import { saleAbi } from "@/abi";
import { explain, wasRejected } from "@/lib/errors";
import { parseUsdc, timeLeft, usdc } from "@/lib/format";
import { phaseOf, type Terms } from "@/lib/phase";

const terms = {
  privateStart: 100n,
  privateEnd: 200n,
  publicStart: 300n,
  publicEnd: 400n,
  hardCap: 1_000n,
} as Terms;

test.each([
  [99, "upcoming"],
  [100, "private"],
  [199, "private"],
  [200, "between"],
  [300, "public"],
  [400, "ended"],
] as const)("at %i the sale is %s", (now, phase) => {
  expect(phaseOf(terms, { status: 0, funded: true, totalRaised: 0n }, now)).toBe(phase);
});

test("a sold-out sale is over before its last round closes", () => {
  const sale = { status: 0, funded: true, totalRaised: 1_000n };
  expect(phaseOf(terms, sale, 150)).toBe("ended");
  expect(phaseOf(terms, { ...sale, status: 1 }, 150)).toBe("successful");
});

test("an unfunded sale isn't open, whatever the clock says", () => {
  expect(phaseOf(terms, { status: 0, funded: false, totalRaised: 0n }, 150)).toBe("unfunded");
});

test.each([
  ["2,500", 2_500_000_000n],
  [" 0.000001 ", 1n],
  ["12.", 12_000_000n],
  ["0.0000001", undefined], // parseUnits would round this
  ["0", undefined],
  ["-5", undefined],
  ["1e3", undefined],
  ["", undefined],
])("parses %j", (text, units) => {
  expect(parseUsdc(text)).toBe(units);
});

test("amounts are shown rounded down", () => {
  expect(usdc(1_999_999n)).toBe("1.99");
});

test("time left", () => {
  expect(timeLeft(2 * 86_400 + 3_661)).toBe("2d 1h 1m");
  expect(timeLeft(61)).toBe("1m 1s");
  expect(timeLeft(-5)).toBe("0m 0s");
});

describe("errors", () => {
  function reverted(errorName: string, args: readonly unknown[] = []) {
    const data = encodeErrorResult({ abi: saleAbi, errorName, args } as never);
    return new BaseError("wrapped", {
      cause: new ContractFunctionRevertedError({
        abi: saleAbi,
        data,
        functionName: "buyPublic",
      }),
    });
  }

  it("puts the amount left into the sentence", () => {
    expect(explain(reverted("BuyerCapExceeded", [500_000_000n]))).toContain("pay 500 USDC");
    expect(explain(reverted("BuyerCapExceeded", [0n]))).toBe(
      "You have used your whole limit for this round.",
    );
  });

  it("decodes errors that come from the token", () => {
    const args = ["0x70997970C51812dc3A010C7d01b50e0d17dc79C8", 1n, 2n];
    expect(explain(reverted("ERC20InsufficientBalance", args))).toBe(
      "There isn't enough USDC in this account.",
    );
  });

  it("names an error it has no sentence for", () => {
    expect(explain(reverted("ReentrancyGuardReentrantCall"))).toContain("ReentrancyGuard");
  });

  it("tells a declined request from a failure", () => {
    expect(wasRejected(new UserRejectedRequestError(new Error("no")))).toBe(true);
    expect(wasRejected(reverted("RoundClosed"))).toBe(false);
  });
});

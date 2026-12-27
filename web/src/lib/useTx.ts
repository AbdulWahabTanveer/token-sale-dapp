"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Abi, Address, ContractFunctionArgs, ContractFunctionName, Hash } from "viem";
import { useConfig, useConnection } from "wagmi";
import { simulateContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { useDeployment } from "./deployment";
import { explain, wasRejected } from "./errors";

export type TxState =
  | { step: "idle" }
  | { step: "signature" | "wallet"; label: string }
  | { step: "pending"; label: string; hash: Hash }
  | { step: "confirmed"; label: string; hash: Hash }
  | { step: "rejected" }
  | { step: "failed"; message: string };

type Call<abi extends Abi, name extends ContractFunctionName<abi, "nonpayable">> = {
  label: string;
  address: Address;
  abi: abi;
  functionName: name;
  args: ContractFunctionArgs<abi, "nonpayable", name>;
};

/// One user action, which may be a signature, an approval and a purchase in a row. The screen always
/// shows the step that is waiting on someone.
export function useTx() {
  const config = useConfig();
  const queryClient = useQueryClient();
  const { address: account } = useConnection();
  const { chainId } = useDeployment();
  const [state, setState] = useState<TxState>({ step: "idle" });

  async function send<const abi extends Abi, name extends ContractFunctionName<abi, "nonpayable">>({
    label,
    ...call
  }: Call<abi, name>) {
    // Simulating first turns a revert into its custom error before any gas is spent.
    const simulate = () => simulateContract(config, { ...call, account, chainId } as never);
    const { request } = await simulate();
    setState({ step: "wallet", label });
    const hash = await writeContract(config, request);
    setState({ step: "pending", label, hash });
    const receipt = await waitForTransactionReceipt(config, { hash, chainId });
    if (receipt.status === "reverted") {
      // Something changed between the simulation and the block. Ask again to learn what.
      await simulate();
      throw new Error("The transaction was included but reverted. Nothing was charged except gas.");
    }
    setState({ step: "confirmed", label, hash });
  }

  async function run(action: () => Promise<void>) {
    let ok = true;
    try {
      await action();
    } catch (error) {
      ok = false;
      setState(
        wasRejected(error) ? { step: "rejected" } : { step: "failed", message: explain(error) },
      );
    }
    await queryClient.invalidateQueries();
    return ok;
  }

  return {
    state,
    busy: state.step === "signature" || state.step === "wallet" || state.step === "pending",
    run,
    send,
    askForSignature: (label: string) => setState({ step: "signature", label }),
    reset: () => setState({ step: "idle" }),
  };
}

export type Tx = ReturnType<typeof useTx>;

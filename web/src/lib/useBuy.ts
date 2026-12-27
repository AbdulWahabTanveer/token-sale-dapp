"use client";

import { type Address, parseSignature } from "viem";
import { useConfig, useConnection } from "wagmi";
import { getBytecode, readContract, signTypedData } from "wagmi/actions";
import { erc20Abi, saleAbi } from "@/abi";
import { allowlistEntry, useDeployment } from "./deployment";
import { wasRejected } from "./errors";
import type { Tx } from "./useTx";

type Purchase = {
  amount: bigint;
  round: "private" | "public";
  referrer: Address;
  /// Chain time, for the permit's deadline.
  now: number;
  separateApproval: boolean;
};

export function useBuy(tx: Tx) {
  const config = useConfig();
  const { address: account } = useConnection();
  const deployment = useDeployment();
  const { chainId, sale: address, usdc } = deployment;
  const usdcContract = { address: usdc, abi: erc20Abi, chainId } as const;

  async function signPermit(owner: Address, { amount, now }: Purchase) {
    const [name, version, nonce] = await Promise.all([
      readContract(config, { ...usdcContract, functionName: "name" }),
      readContract(config, { ...usdcContract, functionName: "version" }),
      readContract(config, { ...usdcContract, functionName: "nonces", args: [owner] }),
    ]);
    const deadline = BigInt(Math.floor(now) + 20 * 60);
    const signature = await signTypedData(config, {
      account: owner,
      domain: { name, version, chainId, verifyingContract: usdc },
      types: {
        Permit: [
          { name: "owner", type: "address" },
          { name: "spender", type: "address" },
          { name: "value", type: "uint256" },
          { name: "nonce", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      },
      primaryType: "Permit",
      message: { owner, spender: address, value: amount, nonce, deadline },
    });
    const { r, s, yParity } = parseSignature(signature);
    return { deadline, v: 27 + yParity, r, s };
  }

  async function buy(purchase: Purchase) {
    const { amount, round, referrer } = purchase;
    if (!account) return;
    const [allowance, code] = await Promise.all([
      readContract(config, {
        ...usdcContract,
        functionName: "allowance",
        args: [account, address],
      }),
      getBytecode(config, { address: account, chainId }),
    ]);

    let permit;
    if (allowance < amount) {
      // A contract wallet has no key to sign a permit with.
      if (!purchase.separateApproval && !code) {
        tx.askForSignature("Sign the USDC approval");
        try {
          permit = await signPermit(account, purchase);
        } catch (error) {
          // Some wallets can't sign typed data. Approving on chain always works.
          if (wasRejected(error)) throw error;
        }
      }
      if (!permit) {
        await tx.send({
          label: "Approve USDC",
          address: usdc,
          abi: erc20Abi,
          functionName: "approve",
          args: [address, amount],
        });
      }
    }

    const sale = { label: "Buy HTD", address, abi: saleAbi } as const;
    if (round === "public") {
      return permit
        ? tx.send({
            ...sale,
            functionName: "buyPublicWithPermit",
            args: [amount, referrer, permit],
          })
        : tx.send({ ...sale, functionName: "buyPublic", args: [amount, referrer] });
    }
    const entry = allowlistEntry(deployment, account);
    if (!entry) return;
    const { cap, proof } = entry;
    return permit
      ? tx.send({
          ...sale,
          functionName: "buyPrivateWithPermit",
          args: [amount, cap, proof, referrer, permit],
        })
      : tx.send({ ...sale, functionName: "buyPrivate", args: [amount, cap, proof, referrer] });
  }

  return (purchase: Purchase) => tx.run(() => buy(purchase));
}

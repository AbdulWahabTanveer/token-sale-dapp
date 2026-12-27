"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { type Address, zeroAddress } from "viem";
import { usePublicClient, useReadContract, useReadContracts } from "wagmi";
import { hardhat } from "wagmi/chains";
import { saleAbi } from "@/abi";
import { useDeployment } from "./deployment";
import { phaseOf, type Terms } from "./phase";

const live = { refetchInterval: 4_000 };

/// Chain time in seconds. The local chain can be days ahead of this computer after a time jump, so
/// everything that depends on a date asks the chain and ticks from there.
function useChainTime() {
  const { chainId } = useDeployment();
  const client = usePublicClient({ chainId });
  const [device, setDevice] = useState<number>();
  useEffect(() => {
    const tick = () => setDevice(Date.now() / 1000);
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);
  const { data: offset } = useQuery({
    queryKey: ["chain-time", chainId],
    ...live,
    queryFn: async () => {
      // An idle Hardhat node mines nothing, so its latest block can be hours old. Its pending block
      // carries the time the next transaction would see.
      const blockTag = chainId === hardhat.id ? "pending" : "latest";
      const block = await client.getBlock({ blockTag });
      return Number(block.timestamp) - Date.now() / 1000;
    },
  });
  return device === undefined || offset === undefined ? undefined : device + offset;
}

export function useSale() {
  const { chainId, sale: address } = useDeployment();
  const now = useChainTime();
  const read = <const name extends string>(functionName: name) =>
    ({ address, abi: saleAbi, functionName, chainId }) as const;

  const { data: t } = useReadContracts({
    allowFailure: false,
    query: { staleTime: Infinity },
    contracts: [
      read("privateStart"),
      read("privateEnd"),
      read("publicStart"),
      read("publicEnd"),
      read("cliff"),
      read("vesting"),
      read("privatePrice"),
      read("publicPrice"),
      read("publicCap"),
      read("softCap"),
      read("hardCap"),
      read("referralPool"),
      read("referralBps"),
    ],
  });
  const { data: s } = useReadContracts({
    allowFailure: false,
    query: live,
    contracts: [
      read("status"),
      read("funded"),
      read("paused"),
      read("owner"),
      read("totalRaised"),
      read("privateRaised"),
      read("totalSold"),
      read("totalBonus"),
      read("totalClaimed"),
      read("totalRefunded"),
    ],
  });
  if (!t || !s || now === undefined) return undefined;

  const terms: Terms = {
    privateStart: t[0],
    privateEnd: t[1],
    publicStart: t[2],
    publicEnd: t[3],
    cliff: t[4],
    vesting: t[5],
    privatePrice: t[6],
    publicPrice: t[7],
    publicCap: t[8],
    softCap: t[9],
    hardCap: t[10],
    referralPool: t[11],
    referralBps: t[12],
  };
  const sale = {
    status: s[0],
    funded: s[1],
    paused: s[2],
    owner: s[3],
    totalRaised: s[4],
    privateRaised: s[5],
    totalSold: s[6],
    totalBonus: s[7],
    totalClaimed: s[8],
    totalRefunded: s[9],
  };
  return { ...sale, terms, now, phase: phaseOf(terms, sale, now) };
}

export type Sale = NonNullable<ReturnType<typeof useSale>>;

export function usePosition(account?: Address) {
  const { chainId, sale } = useDeployment();
  const { data } = useReadContract({
    address: sale,
    abi: saleAbi,
    functionName: "positions",
    args: [account ?? zeroAddress],
    chainId,
    query: { ...live, enabled: account !== undefined },
  });
  if (!data) return undefined;
  const [paidPrivate, paidPublic, bought, bonus, claimed] = data;
  return { paidPrivate, paidPublic, bought, bonus, claimed };
}

"use client";

import { isAddressEqual } from "viem";
import { useConnection, useReadContracts } from "wagmi";
import { erc20Abi, saleAbi } from "@/abi";
import { useDeployment } from "@/lib/deployment";
import { htd, price, short, usdc, when } from "@/lib/format";
import { isOver } from "@/lib/phase";
import { type Sale, useSale } from "@/lib/useSale";
import { useTx } from "@/lib/useTx";
import { NetworkGate } from "./NetworkGate";
import { TxStatus } from "./TxStatus";

const phases: Record<Sale["phase"], string> = {
  unfunded: "Not funded",
  upcoming: "Not open yet",
  private: "Private round open",
  between: "Between rounds",
  public: "Public round open",
  ended: "Over, not settled",
  successful: "Settled, soft cap met",
  failed: "Settled, soft cap missed",
};

export function Admin() {
  const sale = useSale();
  const { address } = useConnection();
  if (!sale) return <main className="notice">Reading the sale from the chain…</main>;
  return (
    <main className="admin">
      <h1>Sale admin</h1>
      <NetworkGate connectFirst={<p>Connect the owner account, {short(sale.owner)}.</p>}>
        {address && isAddressEqual(address, sale.owner) ? (
          <Controls sale={sale} owner={address} />
        ) : (
          <p>
            Only the owner can use this page. That is {short(sale.owner)}, and you are connected as{" "}
            {address && short(address)}.
          </p>
        )}
      </NetworkGate>
    </main>
  );
}

function Controls({ sale, owner }: { sale: Sale; owner: `0x${string}` }) {
  const { terms, phase, paused } = sale;
  const over = isOver(phase);
  const { chainId, sale: address, token, usdc: usdcAddress } = useDeployment();
  const tx = useTx();
  const contract = { address, abi: saleAbi } as const;
  const { data } = useReadContracts({
    allowFailure: false,
    query: { refetchInterval: 4_000 },
    contracts: [
      { address: usdcAddress, abi: erc20Abi, functionName: "balanceOf", args: [address], chainId },
      { ...contract, functionName: "reserved", args: [usdcAddress], chainId },
      { address: token, abi: erc20Abi, functionName: "balanceOf", args: [address], chainId },
      { ...contract, functionName: "reserved", args: [token], chainId },
    ],
  });
  if (!data) return <p>Reading balances…</p>;
  const [usdcHeld, usdcReserved, tokensHeld, tokensReserved] = data;
  const freeUsdc = usdcHeld - usdcReserved;
  const freeTokens = tokensHeld - tokensReserved;

  return (
    <>
      <p className="state">
        {phases[phase]}
        {paused && !over && ", buying paused"}
      </p>
      <div className="scroll" tabIndex={0} role="region" aria-label="Rounds">
        <table>
          <thead>
            <tr>
              <th scope="col">Round</th>
              <th scope="col">Opens</th>
              <th scope="col">Closes</th>
              <th scope="col">Price</th>
              <th scope="col">Raised</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Private</th>
              <td>{when(terms.privateStart)}</td>
              <td>{when(terms.privateEnd)}</td>
              <td>{price(terms.privatePrice)}</td>
              <td>{usdc(sale.privateRaised)} USDC</td>
            </tr>
            <tr>
              <th scope="row">Public</th>
              <td>{when(terms.publicStart)}</td>
              <td>{when(terms.publicEnd)}</td>
              <td>{price(terms.publicPrice)}</td>
              <td>{usdc(sale.totalRaised - sale.privateRaised)} USDC</td>
            </tr>
          </tbody>
        </table>
      </div>
      <dl className="totals">
        <div>
          <dt>Raised</dt>
          <dd>
            {usdc(sale.totalRaised)} of {usdc(terms.hardCap)} USDC
          </dd>
        </div>
        <div>
          <dt>Refunded</dt>
          <dd>{usdc(sale.totalRefunded)} USDC</dd>
        </div>
        <div>
          <dt>Sold</dt>
          <dd>{htd(sale.totalSold)} HTD</dd>
        </div>
        <div>
          <dt>Referral pool used</dt>
          <dd>
            {htd(sale.totalBonus)} of {htd(terms.referralPool)} HTD
          </dd>
        </div>
        <div>
          <dt>Claimed</dt>
          <dd>{htd(sale.totalClaimed)} HTD</dd>
        </div>
        <div>
          <dt>Held for buyers</dt>
          <dd>
            {usdc(usdcReserved)} USDC and {htd(tokensReserved)} HTD
          </dd>
        </div>
      </dl>
      <div className="row">
        <button
          type="button"
          className="plain"
          disabled={tx.busy || over}
          onClick={() =>
            tx.run(() =>
              paused
                ? tx.send({
                    ...contract,
                    label: "Resume buying",
                    functionName: "unpause",
                    args: [],
                  })
                : tx.send({ ...contract, label: "Pause buying", functionName: "pause", args: [] }),
            )
          }
        >
          {paused ? "Resume buying" : "Pause buying"}
        </button>
        <button
          type="button"
          disabled={tx.busy || phase !== "ended"}
          onClick={() =>
            tx.run(() =>
              tx.send({ ...contract, label: "Settle", functionName: "finalize", args: [] }),
            )
          }
        >
          Settle the sale
        </button>
        <button
          type="button"
          disabled={tx.busy || freeUsdc === 0n}
          onClick={() =>
            tx.run(() =>
              tx.send({
                ...contract,
                label: "Withdraw USDC",
                functionName: "withdraw",
                args: [usdcAddress, owner],
              }),
            )
          }
        >
          Withdraw {usdc(freeUsdc)} USDC
        </button>
        <button
          type="button"
          disabled={tx.busy || freeTokens === 0n}
          onClick={() =>
            tx.run(() =>
              tx.send({
                ...contract,
                label: "Withdraw unsold HTD",
                functionName: "withdraw",
                args: [token, owner],
              }),
            )
          }
        >
          Withdraw {htd(freeTokens)} unsold HTD
        </button>
      </div>
      <TxStatus state={tx.state} />
    </>
  );
}

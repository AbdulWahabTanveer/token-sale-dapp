import { hardhat, sepolia } from "wagmi/chains";
import { useDeployment } from "@/lib/deployment";
import { short } from "@/lib/format";
import type { TxState } from "@/lib/useTx";

export function TxStatus({ state }: { state: TxState }) {
  const { chainId } = useDeployment();
  const hash = "hash" in state && (
    <>
      {" "}
      {chainId === hardhat.id ? (
        <code>{short(state.hash)}</code>
      ) : (
        <a href={`${sepolia.blockExplorers.default.url}/tx/${state.hash}`}>{short(state.hash)}</a>
      )}
    </>
  );
  // The live region stays mounted: screen readers miss text that arrives together with its region.
  return (
    <p role="status" className="tx" data-step={state.step}>
      {state.step === "signature" && `${state.label} in your wallet. This one costs nothing.`}
      {state.step === "wallet" && `${state.label}: confirm it in your wallet.`}
      {state.step === "pending" && (
        <>
          {state.label}: waiting for the network.{hash}
        </>
      )}
      {state.step === "confirmed" && (
        <>
          {state.label}: confirmed.{hash}
        </>
      )}
      {state.step === "rejected" && "You declined it in your wallet. Nothing was sent."}
      {state.step === "failed" && state.message}
    </p>
  );
}

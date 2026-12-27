"use client";

import { BuyPanel } from "@/components/BuyPanel";
import { Harbour } from "@/components/Harbour";
import { LocalTools } from "@/components/LocalTools";
import { Position } from "@/components/Position";
import { Terms } from "@/components/Terms";
import { useSale } from "@/lib/useSale";

export default function SalePage() {
  const sale = useSale();
  if (!sale) return <main className="notice">Reading the sale from the chain…</main>;
  return (
    <main>
      <div className="top">
        <Harbour sale={sale} />
        <BuyPanel sale={sale} />
      </div>
      <Position sale={sale} />
      <Terms sale={sale} />
      <LocalTools sale={sale} />
    </main>
  );
}

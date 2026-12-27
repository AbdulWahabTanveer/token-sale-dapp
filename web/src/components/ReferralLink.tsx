"use client";

import { useState } from "react";
import type { Address } from "viem";
import { htd } from "@/lib/format";
import type { Terms } from "@/lib/phase";

export function ReferralLink({ account, terms }: { account: Address; terms: Terms }) {
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/?ref=${account}`;
  return (
    <div className="referral">
      <h3>Your referral link</h3>
      <p>
        You get {Number(terms.referralBps) / 100}% of the HTD someone buys through it, on the same
        release schedule. The pool for this is {htd(terms.referralPool)} HTD for the whole sale, and
        when it runs out there is no more.
      </p>
      <div className="amount">
        <input
          readOnly
          aria-label="Your referral link"
          value={link}
          onFocus={(e) => e.target.select()}
        />
        <button
          type="button"
          className="plain"
          onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true))}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}

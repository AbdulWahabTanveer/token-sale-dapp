"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Wallet } from "./Wallet";

const pages = [
  ["/", "Sale"],
  ["/admin", "Admin"],
] as const;

export function Header() {
  const path = usePathname();
  return (
    <header className="header">
      <Link href="/" className="wordmark">
        Halftide
      </Link>
      <nav aria-label="Pages">
        {pages.map(([href, name]) => (
          <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>
            {name}
          </Link>
        ))}
      </nav>
      <Wallet />
    </header>
  );
}

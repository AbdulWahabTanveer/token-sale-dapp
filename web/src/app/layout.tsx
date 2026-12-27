import "@fontsource-variable/archivo/standard.css";
import "@fontsource-variable/archivo/standard-italic.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Header } from "@/components/Header";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "Halftide token sale (demo)",
  description:
    "A demo token sale for a fictional tide gauge network. Test tokens on a local or test network, no real money.",
};

export const viewport: Viewport = { themeColor: "#16262e" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <aside className="demo-label" aria-label="About this site">
          This is a demo. Halftide is fictional, its tokens are worth nothing, and the contracts
          haven&apos;t been audited.
        </aside>
        <Providers>
          <Header />
          {children}
        </Providers>
      </body>
    </html>
  );
}

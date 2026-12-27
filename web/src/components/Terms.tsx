import { price, usdc, when } from "@/lib/format";
import type { Sale } from "@/lib/useSale";

export function Terms({ sale }: { sale: Sale }) {
  const { terms: t } = sale;
  return (
    <section className="terms" aria-labelledby="terms-title">
      <h2 id="terms-title">Terms, as the contract has them</h2>
      <div className="scroll" tabIndex={0} role="region" aria-label="Rounds">
        <table>
          <thead>
            <tr>
              <th scope="col">Round</th>
              <th scope="col">Opens</th>
              <th scope="col">Closes</th>
              <th scope="col">Price</th>
              <th scope="col">Limit per wallet</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Private</th>
              <td>{when(t.privateStart)}</td>
              <td>{when(t.privateEnd)}</td>
              <td>{price(t.privatePrice)} USDC</td>
              <td>Set per buyer in the allowlist</td>
            </tr>
            <tr>
              <th scope="row">Public</th>
              <td>{when(t.publicStart)}</td>
              <td>{when(t.publicEnd)}</td>
              <td>{price(t.publicPrice)} USDC</td>
              <td>{usdc(t.publicCap)} USDC</td>
            </tr>
          </tbody>
        </table>
      </div>
      <ul className="cautions">
        <li>
          The owner can&apos;t touch the money while the sale is open, and never if it raises less
          than {usdc(t.softCap)} USDC. In that case every buyer takes back exactly what they paid.
        </li>
        <li>
          The owner can pause buying. Settling, claiming and refunds can&apos;t be paused, and the
          dates above can&apos;t be moved.
        </li>
        <li>
          HTD isn&apos;t an investment and nobody promises it will be worth anything. Here it is a
          test token, so it won&apos;t.
        </li>
      </ul>
    </section>
  );
}

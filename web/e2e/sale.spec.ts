import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { parseEther, parseUnits, zeroAddress } from "viem";
import { erc20Abi, saleAbi } from "../src/abi";
import { accounts, chain, declineNext, deployment, openWith, test } from "./fixtures";

const panel = (page: Page) => page.getByRole("region", { name: /^Buy/ });
const tokens = (page: Page) => page.getByRole("region", { name: "Your tokens" });
const jump = (page: Page, to: string) => page.getByRole("button", { name: to }).click();

async function pay(page: Page, amount: string) {
  await panel(page).getByLabel("You pay, in USDC").fill(amount);
  await panel(page).getByRole("button", { name: "Buy HTD" }).click();
}

async function balance(of: "token" | "usdc", account: `0x${string}`) {
  const address = (await deployment())[of];
  return chain.readContract({ address, abi: erc20Abi, functionName: "balanceOf", args: [account] });
}

test("a listed buyer pays with one signature and one transaction", async ({ page }) => {
  await openWith(page, accounts.listed);
  await expect(page.getByTestId("left")).toHaveText("2,500 USDC");
  await panel(page).getByRole("button", { name: "Use maximum" }).click();
  await expect(panel(page)).toContainText("You get 31,250 HTD");

  // Hold the block back so the pending state is there to be seen.
  await chain.setAutomine(false);
  await panel(page).getByRole("button", { name: "Buy HTD" }).click();
  await expect(panel(page).getByRole("status")).toContainText("waiting for the network");
  await chain.mine({ blocks: 1 });
  await chain.setAutomine(true);

  await expect(panel(page).getByRole("status")).toContainText("Buy HTD: confirmed");
  await expect(tokens(page).getByTestId("bought")).toHaveText("31,250 HTD");
  await expect(page.getByTestId("raised")).toHaveText("120,100");
  await expect(page.getByTestId("left")).toHaveText("0 USDC");
  await expect(panel(page)).toContainText("You have used your whole limit for this round.");
  await expect(panel(page).getByLabel("You pay, in USDC")).toBeHidden();
  await expect(panel(page).getByRole("button", { name: "Buy HTD" })).toBeHidden();
});

test("a cap is explained before paying, and when the contract is the one to refuse", async ({
  page,
}) => {
  await openWith(page, accounts.listed);
  await pay(page, "2500.01");
  await expect(panel(page)).toContainText(
    "over your limit for this round. You can still pay 2,500 USDC",
  );

  // The same account buys from somewhere else, after this page last read its position.
  await panel(page).getByLabel("You pay, in USDC").fill("1000");
  const { sale, usdc, allowlist } = await deployment();
  const { cap, proof } = allowlist.find((x) => x.address === accounts.listed)!;
  const amount = parseUnits("2000", 6);
  const from = { account: accounts.listed } as const;
  await chain.writeContract({
    ...from,
    address: usdc,
    abi: erc20Abi,
    functionName: "approve",
    args: [sale, amount],
  });
  await chain.writeContract({
    ...from,
    address: sale,
    abi: saleAbi,
    functionName: "buyPrivate",
    args: [amount, BigInt(cap), proof, zeroAddress],
  });
  await panel(page).getByRole("button", { name: "Buy HTD" }).click();
  await expect(panel(page)).toContainText("You can still pay 500 USDC");
  await expect(page.getByTestId("raised")).toHaveText("119,600");
});

test("anyone can buy in the public round, with a separate approval if they prefer", async ({
  page,
}) => {
  await openWith(page, accounts.notListed, { chainId: 1 });
  await panel(page).getByRole("button", { name: "Switch to Local chain" }).click();
  await expect(panel(page)).toContainText("isn't on the private round's allowlist");

  await jump(page, "Public round opens");
  await expect(page.getByTestId("left")).toHaveText("5,000 USDC");
  await declineNext(page);
  await pay(page, "5000");
  await expect(panel(page).getByRole("status")).toContainText("You declined it");

  await panel(page).getByLabel("Approve USDC in its own transaction").check();
  await panel(page).getByRole("button", { name: "Buy HTD" }).click();
  await expect(panel(page).getByRole("status")).toContainText("Buy HTD: confirmed");
  await expect(tokens(page).getByTestId("bought")).toHaveText("50,000 HTD");
});

test("after a successful sale the buyer claims on schedule and the owner withdraws", async ({
  page,
}) => {
  await openWith(page, accounts.listed);
  await expect(tokens(page).locator("figcaption")).toContainText("If the soft cap is met");
  await pay(page, "2500");
  await expect(page.getByTestId("raised")).toHaveText("120,100");
  await expect(tokens(page).locator("figcaption")).toContainText(/^Nothing unlocks until/);

  await jump(page, "Sale ends");
  await tokens(page).getByRole("button", { name: "Settle the sale" }).click();
  await expect(tokens(page).getByRole("button", { name: /^Claim/ })).toBeDisabled();

  await jump(page, "First tokens unlock");
  await tokens(page)
    .getByRole("button", { name: /^Claim 7,812\.5/ })
    .click();
  await expect(tokens(page).getByRole("status")).toContainText("Claim: confirmed");
  // A quarter, plus the second or two of vesting before the claim landed.
  const claimed = await balance("token", accounts.listed);
  expect(claimed).toBeGreaterThanOrEqual(parseEther("7812.5"));
  expect(claimed).toBeLessThan(parseEther("7813"));

  await jump(page, "Everything unlocked");
  await tokens(page)
    .getByRole("button", { name: /^Claim 23,4/ })
    .click();
  await expect(tokens(page).getByTestId("claimed")).toHaveText("31,250 HTD");
  expect(await balance("token", accounts.listed)).toBe(parseEther("31250"));

  await openWith(await page.context().newPage(), accounts.owner, { path: "/admin" });
  const admin = page.context().pages()[1]!;
  await expect(admin.getByText("Settled, soft cap met")).toBeVisible();
  await expect(admin.getByRole("button", { name: "Pause buying" })).toBeDisabled();
  await admin.getByRole("button", { name: "Withdraw 120,100 USDC" }).click();
  await expect(admin.getByRole("status")).toContainText("Withdraw USDC: confirmed");
  expect(await balance("usdc", accounts.owner)).toBe(parseUnits("120100", 6));
});

test("after a failed sale the buyer gets back exactly what they paid", async ({ page }) => {
  const before = await balance("usdc", accounts.listed);
  await openWith(page, accounts.listed);
  await pay(page, "1234.567891");
  await expect(panel(page).getByRole("status")).toContainText("Buy HTD: confirmed");
  expect(await balance("usdc", accounts.listed)).toBe(before - 1_234_567_891n);

  await jump(page, "Sale ends");
  await tokens(page).getByRole("button", { name: "Settle the sale" }).click();
  await expect(page.getByText("The sale missed its soft cap. Refunds are open")).toBeVisible();
  await tokens(page).getByRole("button", { name: "Refund 1,234.56 USDC" }).click();
  await expect(tokens(page).getByRole("status")).toContainText("Refund: confirmed");
  expect(await balance("usdc", accounts.listed)).toBe(before);
});

test("a referral link pays the referrer, and pausing stops buying", async ({ page, context }) => {
  const referrer = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65"; // one of the seeded buyers
  await openWith(page, accounts.listed, { path: `/?ref=${referrer}` });
  await expect(panel(page)).toContainText("Referred by 0x15d3…6A65");
  await pay(page, "800");
  await expect(panel(page).getByRole("status")).toContainText("Buy HTD: confirmed");
  const { sale } = await deployment();
  const position = await chain.readContract({
    address: sale,
    abi: saleAbi,
    functionName: "positions",
    args: [referrer],
  });
  expect(position[3]).toBe(parseEther("300")); // 3% of 10,000

  const admin = await context.newPage();
  await openWith(admin, accounts.owner, { path: "/admin" });
  await admin.getByRole("button", { name: "Pause buying" }).click();
  await expect(panel(page).getByRole("button", { name: "Buying is paused" })).toBeDisabled();
});

test("has no accessibility violations axe can find, down to 360 pixels", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await openWith(page, accounts.listed);
  await expect(page.getByTestId("left")).toBeVisible();
  const overflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  for (const path of ["Sale", "Admin"]) {
    await page.getByRole("link", { name: path, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(await overflow()).toBeLessThanOrEqual(0);
  }
});

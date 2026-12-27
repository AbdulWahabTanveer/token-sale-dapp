import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  // Every test shares one chain and rewinds it afterwards, so they can't overlap.
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://127.0.0.1:3100",
    // The Chrome that is already installed; CI installs Chromium.
    channel: process.env.CI ? undefined : "chrome",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node ../scripts/demo.mjs --built",
    url: "http://127.0.0.1:3100",
    timeout: 60_000,
    reuseExistingServer: !process.env.CI,
  },
});

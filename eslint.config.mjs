import next from "eslint-config-next/core-web-vitals";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores([
    "**/node_modules",
    "contracts/{artifacts,cache,coverage}",
    "web/.next",
    "web/next-env.d.ts",
    "web/src/abi.ts",
    "web/{test-results,playwright-report}",
  ]),
  tseslint.configs.strict,
  { files: ["web/**/*.{ts,tsx}"], extends: [next], settings: { next: { rootDir: "web" } } },
  { rules: { "@typescript-eslint/no-non-null-assertion": "off" } },
);

import hardhatKeystore from "@nomicfoundation/hardhat-keystore";
import hardhatViem from "@nomicfoundation/hardhat-viem";
import { configVariable, defineConfig } from "hardhat/config";

export default defineConfig({
  plugins: [hardhatViem, hardhatKeystore],
  paths: { sources: "src", tests: { solidity: "test" } },
  solidity: {
    version: "0.8.36",
    settings: { evmVersion: "cancun", optimizer: { enabled: true, runs: 200 } },
  },
  test: {
    solidity: {
      fuzz: { runs: 500 },
      invariant: { runs: 100, depth: 150, failOnRevert: true },
    },
  },
  networks: {
    localhost: { type: "http", url: "http://127.0.0.1:8545" },
    sepolia: {
      type: "http",
      chainType: "l1",
      url: configVariable("SEPOLIA_RPC_URL"),
      accounts: [configVariable("SEPOLIA_PRIVATE_KEY")],
    },
  },
});

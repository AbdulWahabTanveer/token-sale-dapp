// Local chain on 8545, contracts deployed and seeded, web app on 3100. Ctrl+C stops all of it.
// --built serves the production build instead of the dev server; the browser tests use that.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const hardhat = `${root}node_modules/hardhat/dist/src/cli.js`;
const next = `${root}node_modules/next/dist/bin/next`;
const rpc = "http://127.0.0.1:8545";
const children = [];

// The CLIs are started with node directly: npx on Windows leaves the real process behind when the
// wrapper is killed.
function run(script, args, cwd, stdio = "inherit") {
  const child = spawn(process.execPath, [script, ...args], { cwd: root + cwd, stdio });
  children.push(child);
  return child;
}

function stop(code) {
  for (const child of children) child.kill();
  process.exit(code);
}

const chainIsUp = () =>
  fetch(rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
  }).then(
    (res) => res.ok,
    () => false,
  );

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

if (await chainIsUp()) {
  console.error("Something is already listening on 8545. Stop it first.");
  process.exit(1);
}

// The node logs every call the web app makes, which buries everything else.
const chain = run(hardhat, ["node", "--port", "8545"], "contracts", [
  "ignore",
  "ignore",
  "inherit",
]);
chain.on("exit", (code) => stop(code ?? 1));
for (let i = 0; !(await chainIsUp()); i++) {
  if (i > 120) {
    console.error("The local chain did not start.");
    stop(1);
  }
  await new Promise((resolve) => setTimeout(resolve, 250));
}

const deploy = run(hardhat, ["run", "scripts/deploy.ts", "--network", "localhost"], "contracts");
if ((await new Promise((resolve) => deploy.on("exit", resolve))) !== 0) stop(1);

const mode = process.argv.includes("--built") ? "start" : "dev";
const web = run(next, [mode, "--port", "3100", "--hostname", "127.0.0.1"], "web");
web.on("exit", (code) => stop(code ?? 1));
console.log("\nOpen http://127.0.0.1:3100\n");

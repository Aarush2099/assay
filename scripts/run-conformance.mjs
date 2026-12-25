import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startCluster } from "./dev-cluster.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const checkerPath = path.resolve(rootDir, "..", "agentic-web", "conformance", "check_site.mjs");

const extraArgs = process.argv.slice(2);
const targets = [
  { name: "buyer", url: "http://localhost:4100/" },
  { name: "vendor-a", url: "http://localhost:4101/" },
  { name: "vendor-b", url: "http://localhost:4102/" },
];

const servers = startCluster();

await new Promise((r) => setTimeout(r, 400));

function runCheck(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, {
      stdio: "inherit",
      env: process.env,
    });
    child.on("close", (code) => resolve(code ?? 1));
    child.on("error", () => resolve(1));
  });
}

let overallExit = 0;
try {
  for (const t of targets) {
    console.log(`\n=== CONFORMANCE: ${t.name} (${t.url}) ===`);
    const args = [checkerPath, t.url, ...extraArgs];
    console.log(`> node ${args.join(" ")}`);
    const code = await runCheck(args);
    if (code !== 0) {
      overallExit = code;
    }
  }
} finally {
  for (const s of servers) s.close();
}

process.exit(overallExit);

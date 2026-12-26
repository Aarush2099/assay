import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const LOCAL_DEFAULTS = {
  buyer: "http://localhost:4100",
  vendorA: "http://localhost:4101",
  vendorB: "http://localhost:4102",
};

function parseArgs(argv) {
  if (argv.includes("--reset-local")) {
    return { ...LOCAL_DEFAULTS, resetLocal: true };
  }
  const out = { ...LOCAL_DEFAULTS, resetLocal: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--buyer" && argv[i + 1]) out.buyer = argv[++i].replace(/\/$/, "");
    else if (a === "--vendor-a" && argv[i + 1]) out.vendorA = argv[++i].replace(/\/$/, "");
    else if (a === "--vendor-b" && argv[i + 1]) out.vendorB = argv[++i].replace(/\/$/, "");
  }
  return out;
}

function writeJson(filePath, obj) {
  fs.writeFileSync(filePath, JSON.stringify(obj, null, 2) + "\n", "utf8");
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeCorsConfigs(appDir) {
  const headersTxt = [
    "/agent-manifest.json",
    "  Access-Control-Allow-Origin: *",
    "  Access-Control-Allow-Methods: GET, HEAD, OPTIONS",
    "",
    "/*.network.json",
    "  Access-Control-Allow-Origin: *",
    "  Access-Control-Allow-Methods: GET, HEAD, OPTIONS",
    "",
    "/links.json",
    "  Access-Control-Allow-Origin: *",
    "  Access-Control-Allow-Methods: GET, HEAD, OPTIONS",
    "",
    "/.well-known/trustreceipt-keys.json",
    "  Access-Control-Allow-Origin: *",
    "  Access-Control-Allow-Methods: GET, HEAD, OPTIONS",
    "",
    "/quotes/*",
    "  Access-Control-Allow-Origin: *",
    "  Access-Control-Allow-Methods: GET, HEAD, OPTIONS",
    "",
    "/evidence/*",
    "  Access-Control-Allow-Origin: *",
    "  Access-Control-Allow-Methods: GET, HEAD, OPTIONS",
    "",
  ].join("\n");
  fs.writeFileSync(path.join(appDir, "_headers"), headersTxt, "utf8");

  const corsHeaders = [
    { key: "Access-Control-Allow-Origin", value: "*" },
    { key: "Access-Control-Allow-Methods", value: "GET, HEAD, OPTIONS" },
  ];
  const vercelJson = {
    headers: [
      { source: "/agent-manifest.json", headers: corsHeaders },
      { source: "/(.*)\\.network\\.json", headers: corsHeaders },
      { source: "/links.json", headers: corsHeaders },
      { source: "/.well-known/trustreceipt-keys.json", headers: corsHeaders },
      { source: "/quotes/(.*)", headers: corsHeaders },
      { source: "/evidence/(.*)", headers: corsHeaders },
    ],
  };
  writeJson(path.join(appDir, "vercel.json"), vercelJson);
}

function main() {
  const cfg = parseArgs(process.argv.slice(2));
  console.log(`Configuring TrustReceipt origins (${cfg.resetLocal ? "reset-local" : "custom"}):`);
  console.log(`  buyer:    ${cfg.buyer}`);
  console.log(`  vendor-a: ${cfg.vendorA}`);
  console.log(`  vendor-b: ${cfg.vendorB}`);

  // 1. Update apps/buyer/agent-manifest.json
  const manifestPath = path.join(rootDir, "apps", "buyer", "agent-manifest.json");
  const manifest = readJson(manifestPath);
  manifest.allowed_peers = [cfg.vendorA, cfg.vendorB];
  writeJson(manifestPath, manifest);

  // 2. Update apps/buyer/trustreceipt_buyer.network.json
  const networkPath = path.join(rootDir, "apps", "buyer", "trustreceipt_buyer.network.json");
  const network = readJson(networkPath);
  const front = network.tools?.find((t) => t.name === "organizer_front_man");
  if (front && Array.isArray(front.tools)) {
    front.tools = front.tools.map((tool) => {
      if (typeof tool === "string" && tool.endsWith("/vendor_a_catering")) return `${cfg.vendorA}/vendor_a_catering`;
      if (typeof tool === "string" && tool.endsWith("/vendor_b_catering")) return `${cfg.vendorB}/vendor_b_catering`;
      return tool;
    });
  }
  writeJson(networkPath, network);

  // 3. Update apps/buyer/links.json
  const linksPath = path.join(rootDir, "apps", "buyer", "links.json");
  writeJson(linksPath, {
    version: 1,
    networks: {
      trustreceipt_buyer: {
        vendor_a: `${cfg.vendorA}/vendor_a_catering`,
        vendor_b: `${cfg.vendorB}/vendor_b_catering`,
      },
    },
  });

  // 4. Update default vendor origins in apps/buyer/site-actions.js
  const siteActionsPath = path.join(rootDir, "apps", "buyer", "site-actions.js");
  let siteActions = fs.readFileSync(siteActionsPath, "utf8");
  siteActions = siteActions
    .replace(
      /export let DEFAULT_VENDOR_A_ORIGIN = "[^"]+";/,
      `export let DEFAULT_VENDOR_A_ORIGIN = "${cfg.vendorA}";`
    )
    .replace(
      /export let DEFAULT_VENDOR_B_ORIGIN = "[^"]+";/,
      `export let DEFAULT_VENDOR_B_ORIGIN = "${cfg.vendorB}";`
    );
  fs.writeFileSync(siteActionsPath, siteActions, "utf8");

  // 5. Write static CORS header configs (_headers + vercel.json) for all 3 apps
  for (const app of ["buyer", "vendor-a", "vendor-b"]) {
    writeCorsConfigs(path.join(rootDir, "apps", app));
  }

  // 6. Regenerate signed fixtures & pinned keys for the exact target origins
  const genScript = path.join(rootDir, "scripts", "generate-signed-fixtures.mjs");
  const res = spawnSync(
    process.execPath,
    [
      genScript,
      "--buyer-origin",
      cfg.buyer,
      "--vendor-a-origin",
      cfg.vendorA,
      "--vendor-b-origin",
      cfg.vendorB,
    ],
    { stdio: "inherit" }
  );
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }

  console.log("Origin configuration & CORS header generation complete.");
}

main();

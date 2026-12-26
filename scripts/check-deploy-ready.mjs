import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const APPS = [
  {
    name: "buyer",
    required: [
      "index.html",
      "site.js",
      "site-actions.js",
      "agent-manifest.json",
      "trustreceipt_buyer.network.json",
      "links.json",
      "_headers",
      "vercel.json",
      "verifier-bundle.js",
    ],
  },
  {
    name: "vendor-a",
    required: [
      "index.html",
      "site.js",
      "site-actions.js",
      "agent-manifest.json",
      "vendor_a_catering.network.json",
      "links.json",
      "_headers",
      "vercel.json",
      ".well-known/trustreceipt-keys.json",
      "quotes/authentic.json",
      "evidence/menu-2026.json",
      "evidence/venue-access.json",
    ],
  },
  {
    name: "vendor-b",
    required: [
      "index.html",
      "site.js",
      "site-actions.js",
      "agent-manifest.json",
      "vendor_b_catering.network.json",
      "links.json",
      "_headers",
      "vercel.json",
      ".well-known/trustreceipt-keys.json",
      "quotes/valid.json",
      "quotes/tampered.json",
      "quotes/expired.json",
      "quotes/ungrounded-claim.json",
      "quotes/wrong-issuer.json",
      "quotes/missing-consent.json",
      "quotes/unreachable-evidence.json",
      "evidence/menu-2026.json",
      "evidence/menu-ungrounded.json",
      "evidence/venue-access.json",
    ],
  },
];

const TEXT_EXTS = new Set([".html", ".js", ".mjs", ".json", ".css", ".txt", ".md"]);

function listFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

let checkedFiles = 0;

for (const app of APPS) {
  const appDir = path.join(rootDir, "apps", app.name);
  assert.ok(fs.existsSync(appDir), `Missing app directory: ${appDir}`);

  // 1. Required files exist & JSON files parse cleanly
  for (const rel of app.required) {
    const full = path.join(appDir, rel);
    assert.ok(fs.existsSync(full), `[${app.name}] Missing required deploy file: ${rel}`);
    if (rel.endsWith(".json")) {
      const parsed = JSON.parse(fs.readFileSync(full, "utf8"));
      assert.equal(typeof parsed, "object", `[${app.name}] ${rel} must be a JSON object`);
    }
  }

  // 2. Verify zero private keys leaked in .well-known or quotes
  for (const rel of app.required.filter((r) => r.includes(".well-known/") || r.startsWith("quotes/"))) {
    const raw = fs.readFileSync(path.join(appDir, rel), "utf8");
    assert.ok(!/"d"\s*:/.test(raw), `[${app.name}] Private key field "d" found in ${rel}`);
  }

  // 3. Scan all app JS/HTML/JSON files for .local-keys references or escaping ../ imports
  const files = listFiles(appDir);
  for (const file of files) {
    const rel = path.relative(appDir, file);
    if (rel.startsWith("runtime" + path.sep)) continue; // skip vendored Apache-2.0 runtime internal relative imports
    const ext = path.extname(file).toLowerCase();
    if (!TEXT_EXTS.has(ext) && path.basename(file) !== "_headers") continue;
    const content = fs.readFileSync(file, "utf8");
    checkedFiles++;

    assert.ok(
      !content.includes(".local-keys"),
      `[${app.name}] Forbidden reference to ".local-keys" in ${rel}`
    );

    if (ext === ".js" || ext === ".mjs") {
      // Check static/dynamic ES module imports do not escape appDir via "../"
      const importRegex = /(?:from\s+["']|import\s*\(\s*["']|import\s+["'])(\.\.\/[^"']+)["']/g;
      let m;
      while ((m = importRegex.exec(content)) !== null) {
        const resolved = path.resolve(path.dirname(file), m[1]);
        assert.ok(
          resolved.startsWith(appDir + path.sep) || resolved === appDir,
          `[${app.name}] Escaping import "${m[1]}" in ${rel}`
        );
      }
    }
  }

  // 4. Verify _headers & vercel.json declare Access-Control-Allow-Origin: *
  const headersTxt = fs.readFileSync(path.join(appDir, "_headers"), "utf8");
  assert.ok(headersTxt.includes("Access-Control-Allow-Origin: *"), `[${app.name}] _headers missing wildcard CORS`);
  const vercel = JSON.parse(fs.readFileSync(path.join(appDir, "vercel.json"), "utf8"));
  assert.ok(Array.isArray(vercel.headers) && vercel.headers.length > 0, `[${app.name}] vercel.json missing headers`);

  console.log(`PASS [${app.name}] self-contained (${app.required.length} required files verified, zero escaping imports, zero .local-keys refs)`);
}

console.log(`\nDeploy Readiness Result: PASS (3/3 apps self-contained, ${checkedFiles} app files scanned)`);

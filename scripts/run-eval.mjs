import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildBrowserVerifier } from "./build-browser-verifier.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const ORIGIN_A = "http://localhost:4101";
const ORIGIN_B = "http://localhost:4102";
const CLASSES = ["VERIFIED", "REJECTED", "ABSTAIN"];

function reorderKeys(value) {
  if (Array.isArray(value)) return value.map(reorderKeys);
  if (value && typeof value === "object") {
    const keys = Object.keys(value).reverse();
    const out = {};
    for (const k of keys) out[k] = reorderKeys(value[k]);
    return out;
  }
  return value;
}

async function digestB64Url(text, sha256, base64UrlEncode) {
  return base64UrlEncode(await sha256(new TextEncoder().encode(text)));
}

async function sign(quote, privKey, signCanonical) {
  quote.integrity = {
    canonicalization: "JCS-RFC8785",
    payloadDigestSha256: "",
    signatureAlg: "Ed25519",
    signatureBase64Url: "",
  };
  const s = await signCanonical(quote, privKey);
  quote.integrity.payloadDigestSha256 = s.payloadDigestSha256;
  quote.integrity.signatureBase64Url = s.signatureBase64Url;
  return quote;
}

async function buildCase(scenario, nowIso, keysA, keysARotated, keysB, attackerKeys, verifier) {
  const { signCanonical, sha256, base64UrlEncode } = verifier;
  const menuOk = JSON.stringify({ vegan: true, gluten_free: true, halal: true, menu: "2026" });
  const menuNoProof = JSON.stringify({ menu: "2026", items: ["Pasta"] });
  const accessOk = JSON.stringify({ wheelchair_accessible: true, step_free_entry: true });
  const malformedEvidence = "<html><body>Temporary maintenance notice</body></html>";

  const dMenuOk = await digestB64Url(menuOk, sha256, base64UrlEncode);
  const dMenuNoProof = await digestB64Url(menuNoProof, sha256, base64UrlEncode);
  const dAccessOk = await digestB64Url(accessOk, sha256, base64UrlEncode);
  const dMalformed = await digestB64Url(malformedEvidence, sha256, base64UrlEncode);

  const evidenceMap = {
    [`${ORIGIN_A}/evidence/menu-2026.json`]: { status: 200, text: menuOk },
    [`${ORIGIN_A}/evidence/venue-access.json`]: { status: 200, text: accessOk },
    [`${ORIGIN_A}/evidence/menu-no-proof.json`]: { status: 200, text: menuNoProof },
    [`${ORIGIN_A}/evidence/menu-malformed.html`]: { status: 200, text: malformedEvidence },
    [`${ORIGIN_B}/evidence/menu-2026.json`]: { status: 200, text: menuOk },
    [`${ORIGIN_B}/evidence/venue-access.json`]: { status: 200, text: accessOk },
  };

  let constraints = {
    maxBudget: 2500,
    currency: "USD",
    minHeadcount: 80,
    requiredDietary: ["vegan"],
    requiredAccessibility: ["wheelchair_accessible"],
  };
  let expectedOrigin = ORIGIN_A;
  let pinStatus = 200;
  let signerKey = keysA.privateKeyJwk;

  let quote = {
    schemaVersion: "1.0.0",
    quoteId: scenario.id,
    issuer: { origin: ORIGIN_A, agentId: "vendor-a-catering", publicKeyJwk: keysA.publicKeyJwk },
    issuedAt: "2026-12-26T00:00:00Z",
    expiresAt: "2027-02-01T00:00:00Z",
    offer: {
      totalPrice: { amount: 2400, currency: "USD" },
      headcount: 80,
      dietary: [{ tag: "vegan", supported: true, evidenceUrl: `${ORIGIN_A}/evidence/menu-2026.json#vegan`, evidenceDigestSha256: dMenuOk }],
      accessibility: [{ tag: "wheelchair_accessible", supported: true, evidenceUrl: `${ORIGIN_A}/evidence/venue-access.json`, evidenceDigestSha256: dAccessOk }],
    },
    consent: {
      scope: ["quote:read"],
      requiresUserConfirmationFor: ["offer:accept", "payment:authorize"],
      piiMinimized: true,
    },
  };

  const m = scenario.mutation;
  if (m === "valid-reordered-keys") {
    quote = await sign(quote, signerKey, signCanonical);
    quote = reorderKeys(quote);
  } else if (m === "valid-exact-budget") {
    quote.offer.totalPrice.amount = 2500;
    quote.offer.headcount = 100;
    quote.offer.dietary.push({ tag: "gluten_free", supported: true, evidenceUrl: `${ORIGIN_A}/evidence/menu-2026.json#gluten_free`, evidenceDigestSha256: dMenuOk });
    constraints = { ...constraints, maxBudget: 2500, minHeadcount: 100, requiredDietary: ["vegan", "gluten_free"] };
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "valid-eur-reqid") {
    quote.requestId = "req-eu-2026";
    quote.offer.totalPrice = { amount: 1800, currency: "EUR" };
    quote.offer.headcount = 50;
    constraints = { maxBudget: 2000, currency: "EUR", minHeadcount: 50, requestId: "req-eu-2026", requiredDietary: ["vegan"], requiredAccessibility: ["wheelchair_accessible"] };
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "tamper-price-reordered") {
    quote = await sign(quote, signerKey, signCanonical);
    quote = reorderKeys(quote);
    quote.offer.totalPrice.amount = 2399;
  } else if (m === "tamper-1-dollar") {
    quote = await sign(quote, signerKey, signCanonical);
    quote.offer.totalPrice.amount = 2399;
  } else if (m === "tamper-headcount") {
    quote = await sign(quote, signerKey, signCanonical);
    quote.offer.headcount = 120;
  } else if (m === "tamper-payload-digest") {
    quote = await sign(quote, signerKey, signCanonical);
    quote.integrity.payloadDigestSha256 = "AAAA_tampered_digest";
  } else if (m === "expired-1h") {
    quote.expiresAt = "2026-12-26T11:00:00Z";
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "expired-1s") {
    quote.expiresAt = "2026-12-26T11:59:59Z";
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "expires-eq-issued") {
    quote.issuedAt = "2026-12-26T10:00:00Z";
    quote.expiresAt = "2026-12-26T10:00:00Z";
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "future-issued-6m") {
    quote.issuedAt = "2026-12-26T12:06:00Z";
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "wrong-issuer-origin") {
    quote.issuer.origin = ORIGIN_B;
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "self-signed-spoof") {
    quote.issuer.publicKeyJwk = attackerKeys.publicKeyJwk;
    signerKey = attackerKeys.privateKeyJwk;
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "pinned-keys-404") {
    pinStatus = 404;
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "missing-offer-accept") {
    quote.consent.requiresUserConfirmationFor = ["payment:authorize"];
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "missing-payment-auth") {
    quote.consent.requiresUserConfirmationFor = ["offer:accept"];
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "wildcard-scope") {
    quote.consent.scope = ["*"];
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "evidence-cross-origin") {
    expectedOrigin = ORIGIN_B;
    quote.issuer = { origin: ORIGIN_B, agentId: "vendor-b-catering", publicKeyJwk: keysB.publicKeyJwk };
    signerKey = keysB.privateKeyJwk;
    quote.offer.dietary = [{ tag: "vegan", supported: true, evidenceUrl: `${ORIGIN_A}/evidence/menu-2026.json#vegan`, evidenceDigestSha256: dMenuOk }];
    quote.offer.accessibility = [{ tag: "wheelchair_accessible", supported: true, evidenceUrl: `${ORIGIN_B}/evidence/venue-access.json`, evidenceDigestSha256: dAccessOk }];
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "evidence-file-scheme") {
    quote.offer.dietary = [{ tag: "vegan", supported: true, evidenceUrl: "file:///etc/passwd", evidenceDigestSha256: dMenuOk }];
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "evidence-metadata-ip") {
    quote.offer.dietary = [{ tag: "vegan", supported: true, evidenceUrl: "http://169.254.169.254/latest/meta-data/", evidenceDigestSha256: dMenuOk }];
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "evidence-digest-mismatch") {
    evidenceMap[`${ORIGIN_A}/evidence/menu-2026.json`] = { status: 200, text: JSON.stringify({ vegan: true, altered: true }) };
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "over-budget" || m === "over-budget-1") {
    quote.offer.totalPrice.amount = m === "over-budget" ? 3100 : 2501;
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "request-id-mismatch") {
    quote.requestId = "req-wrong";
    constraints.requestId = "req-expected";
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "unsupported-dietary") {
    quote.offer.dietary[0].supported = false;
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "currency-mismatch-jpy") {
    quote.offer.totalPrice.currency = "JPY";
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "under-headcount") {
    quote.offer.headcount = 40;
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "unreachable-404") {
    quote.offer.dietary[0].evidenceUrl = `${ORIGIN_A}/evidence/missing-404.json#vegan`;
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "evidence-lacks-proof") {
    quote.offer.dietary[0].evidenceUrl = `${ORIGIN_A}/evidence/menu-no-proof.json#vegan`;
    quote.offer.dietary[0].evidenceDigestSha256 = dMenuNoProof;
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "no-evidence-url") {
    quote.offer.dietary = [{ tag: "vegan", supported: true }];
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "valid-multi-dietary-access") {
    quote.offer.dietary = [
      { tag: "vegan", supported: true, evidenceUrl: `${ORIGIN_A}/evidence/menu-2026.json#vegan`, evidenceDigestSha256: dMenuOk },
      { tag: "gluten_free", supported: true, evidenceUrl: `${ORIGIN_A}/evidence/menu-2026.json#gluten_free`, evidenceDigestSha256: dMenuOk },
      { tag: "halal", supported: true, evidenceUrl: `${ORIGIN_A}/evidence/menu-2026.json#halal`, evidenceDigestSha256: dMenuOk },
    ];
    quote.offer.accessibility = [
      { tag: "wheelchair_accessible", supported: true, evidenceUrl: `${ORIGIN_A}/evidence/venue-access.json#wheelchair_accessible`, evidenceDigestSha256: dAccessOk },
      { tag: "step_free_entry", supported: true, evidenceUrl: `${ORIGIN_A}/evidence/venue-access.json#step_free_entry`, evidenceDigestSha256: dAccessOk },
    ];
    constraints = {
      ...constraints,
      requiredDietary: ["vegan", "gluten_free", "halal"],
      requiredAccessibility: ["wheelchair_accessible", "step_free_entry"],
    };
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "valid-boundary-2500") {
    quote.offer.totalPrice = { amount: 2500, currency: "USD" };
    constraints = { ...constraints, maxBudget: 2500 };
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "valid-rotated-kid") {
    quote.issuer.publicKeyJwk = keysARotated.publicKeyJwk;
    signerKey = keysARotated.privateKeyJwk;
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "expired-1s-boundary") {
    quote.expiresAt = new Date(Date.parse(nowIso) - 1000).toISOString();
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "tamper-1-dollar-up") {
    quote = await sign(quote, signerKey, signCanonical);
    quote.offer.totalPrice.amount = 2401;
  } else if (m === "malformed-evidence-body") {
    quote.offer.dietary[0].evidenceUrl = `${ORIGIN_A}/evidence/menu-malformed.html#vegan`;
    quote.offer.dietary[0].evidenceDigestSha256 = dMalformed;
    quote = await sign(quote, signerKey, signCanonical);
  } else {
    quote = await sign(quote, signerKey, signCanonical);
  }

  const context = {
    nowIso,
    expectedOrigin,
    allowLoopback: true,
    fetchIssuerKeys: async (origin) => {
      if (pinStatus !== 200) return { status: pinStatus, keys: [] };
      if (origin === ORIGIN_A) {
        return {
          status: 200,
          keys: [
            { kid: "va-1", origin: ORIGIN_A, publicKeyJwk: keysA.publicKeyJwk },
            { kid: "va-2-rotated", origin: ORIGIN_A, publicKeyJwk: keysARotated.publicKeyJwk },
          ],
        };
      }
      if (origin === ORIGIN_B) return { status: 200, keys: [{ kid: "vb-1", origin: ORIGIN_B, publicKeyJwk: keysB.publicKeyJwk }] };
      return { status: 404, keys: [] };
    },
    fetchEvidence: async (url) => {
      const hit = evidenceMap[url];
      if (!hit) return { ok: false, status: 404 };
      return { ok: true, status: hit.status, bytes: new TextEncoder().encode(hit.text), text: hit.text };
    },
  };

  return { quote, constraints, context };
}

/**
 * Ablation Baseline (System 2): Schema + Ed25519 signature + budget check ONLY.
 * Deliberately omits issuer-key pinning, expiry strictness, consent gates,
 * evidence URL origin/scheme guard, raw-byte digest check, and semantic proof check.
 */
async function verifySignatureSchemaOnlyBaseline(quote, constraints, verifier) {
  const { verifyCanonicalSignature } = verifier;
  const schemaOk =
    quote &&
    typeof quote.schemaVersion === "string" &&
    typeof quote.quoteId === "string" &&
    quote.issuer?.publicKeyJwk &&
    quote.offer?.totalPrice &&
    typeof quote.offer.totalPrice.amount === "number" &&
    quote.integrity?.signatureBase64Url;
  if (!schemaOk) return "REJECTED";
  const sig = await verifyCanonicalSignature(
    quote,
    quote.integrity.signatureBase64Url,
    quote.issuer.publicKeyJwk
  );
  if (!sig.signatureValid) return "REJECTED";
  if (quote.offer.totalPrice.amount > constraints.maxBudget) return "REJECTED";
  return "VERIFIED";
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function computeMetrics(rows) {
  const total = rows.length;
  const exactMatches = rows.filter((r) => r.predicted === r.expected).length;
  const nonVerified = rows.filter((r) => r.expected !== "VERIFIED");
  const falseAccepts = nonVerified.filter((r) => r.predicted === "VERIFIED").length;

  const perClass = {};
  for (const cls of CLASSES) {
    const tp = rows.filter((r) => r.expected === cls && r.predicted === cls).length;
    const fp = rows.filter((r) => r.expected !== cls && r.predicted === cls).length;
    const fn = rows.filter((r) => r.expected === cls && r.predicted !== cls).length;
    perClass[cls] = {
      tp,
      fp,
      fn,
      precision: tp + fp === 0 ? null : tp / (tp + fp),
      recall: tp + fn === 0 ? null : tp / (tp + fn),
    };
  }

  const lats = rows.map((r) => r.latencyMs).sort((a, b) => a - b);
  const meanMs = lats.reduce((a, b) => a + b, 0) / Math.max(1, lats.length);

  return {
    total,
    exactMatches,
    accuracy: exactMatches / Math.max(1, total),
    falseAccepts,
    nonVerifiedCount: nonVerified.length,
    falseAcceptRate: falseAccepts / Math.max(1, nonVerified.length),
    perClass,
    latency: {
      p50Ms: percentile(lats, 50),
      p95Ms: percentile(lats, 95),
      meanMs,
    },
  };
}

function pct(v) {
  return v === null ? "n/a" : `${(v * 100).toFixed(1)}%`;
}

function ms(v) {
  return `${v.toFixed(2)} ms`;
}

async function runLlmIfRequested(withLlm, dataset, builtCases) {
  if (!withLlm) return { status: "NOT_RUN_FLAG_OFF", metrics: null };
  const apiKey = process.env.EVAL_LLM_API_KEY;
  const baseUrl = process.env.EVAL_LLM_BASE_URL;
  const model = process.env.EVAL_LLM_MODEL;
  if (!apiKey || !baseUrl || !model) {
    return { status: "NOT_RUN_NO_API_KEY", metrics: null };
  }
  const rows = [];
  for (let i = 0; i < dataset.scenarios.length; i++) {
    const s = dataset.scenarios[i];
    const { quote, constraints } = builtCases[i];
    const t0 = performance.now();
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [
          {
            role: "system",
            content: "Return ONLY one word: VERIFIED, REJECTED, or ABSTAIN.",
          },
          {
            role: "user",
            content: JSON.stringify({ nowIso: dataset.nowIso, constraints, quote }),
          },
        ],
      }),
    });
    const latencyMs = performance.now() - t0;
    const data = await res.json();
    const raw = String(data?.choices?.[0]?.message?.content ?? "").toUpperCase();
    const predicted = raw.includes("VERIFIED")
      ? "VERIFIED"
      : raw.includes("ABSTAIN")
      ? "ABSTAIN"
      : "REJECTED";
    rows.push({ id: s.id, expected: s.label, predicted, latencyMs });
  }
  return { status: "EXECUTED", model, metrics: computeMetrics(rows), rows };
}

async function main() {
  const withLlm = process.argv.includes("--with-llm");
  const bundlePath = path.join(rootDir, "apps", "buyer", "verifier-bundle.js");
  if (!fs.existsSync(bundlePath)) await buildBrowserVerifier();
  const verifier = await import(pathToFileURL(bundlePath).href);

  const keysA = await verifier.generateEd25519KeyPair();
  const keysARotated = await verifier.generateEd25519KeyPair();
  const keysB = await verifier.generateEd25519KeyPair();
  const attackerKeys = await verifier.generateEd25519KeyPair();

  const splits = ["dev-12.json", "holdout-30.json"];
  const report = {
    generatedAt: new Date().toISOString(),
    withLlmFlag: withLlm,
    llmStatus: !withLlm
      ? "NOT_RUN_NO_API_KEY"
      : process.env.EVAL_LLM_API_KEY && process.env.EVAL_LLM_BASE_URL && process.env.EVAL_LLM_MODEL
      ? "EXECUTED"
      : "NOT_RUN_NO_API_KEY",
    splits: {},
  };

  for (const file of splits) {
    const dataset = JSON.parse(
      fs.readFileSync(path.join(rootDir, "eval", "scenarios", file), "utf8")
    );
    const builtCases = [];
    for (const s of dataset.scenarios) {
      builtCases.push(await buildCase(s, dataset.nowIso, keysA, keysARotated, keysB, attackerKeys, verifier));
    }

    // System 1: TrustReceipt Deterministic Verifier
    const trRows = [];
    for (let i = 0; i < dataset.scenarios.length; i++) {
      const s = dataset.scenarios[i];
      const { quote, constraints, context } = builtCases[i];
      const t0 = performance.now();
      const receipt = await verifier.verifyQuote(quote, constraints, context);
      const latencyMs = performance.now() - t0;
      trRows.push({ id: s.id, category: s.category, expected: s.label, predicted: receipt.verdict, latencyMs });
    }

    // System 2: Signature+Schema-Only Baseline (ablation)
    const baseRows = [];
    for (let i = 0; i < dataset.scenarios.length; i++) {
      const s = dataset.scenarios[i];
      const { quote, constraints } = builtCases[i];
      const t0 = performance.now();
      const predicted = await verifySignatureSchemaOnlyBaseline(quote, constraints, verifier);
      const latencyMs = performance.now() - t0;
      baseRows.push({ id: s.id, category: s.category, expected: s.label, predicted, latencyMs });
    }

    // System 3: Optional LLM-Only Baseline (never fabricated)
    const llmRes = await runLlmIfRequested(withLlm, dataset, builtCases);

    report.splits[dataset.split] = {
      total: dataset.scenarios.length,
      trustReceipt: { metrics: computeMetrics(trRows), rows: trRows },
      sigSchemaBaseline: { metrics: computeMetrics(baseRows), rows: baseRows },
      llmBaseline: llmRes,
    };
  }

  fs.mkdirSync(path.join(rootDir, "eval", "results"), { recursive: true });
  fs.writeFileSync(
    path.join(rootDir, "eval", "results", "latest.json"),
    JSON.stringify(report, null, 2) + "\n",
    "utf8"
  );

  // Build Markdown table
  const lines = [
    "# TrustReceipt Benchmark Results",
    "",
    `Generated: \`${report.generatedAt}\` (real executed runs only; zero simulated LLM outputs).`,
    "",
    "## Summary Table",
    "",
    "| Split | System | Accuracy | False-Accept Rate (FAR) | VERIFIED (P/R) | REJECTED (P/R) | ABSTAIN (P/R) | Latency p50 / p95 / mean |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  ];

  for (const [splitName, s] of Object.entries(report.splits)) {
    const tr = s.trustReceipt.metrics;
    const bl = s.sigSchemaBaseline.metrics;
    lines.push(
      `| \`${splitName}\` (n=${s.total}) | **TrustReceipt Deterministic** | **${pct(tr.accuracy)}** (${tr.exactMatches}/${tr.total}) | **${pct(tr.falseAcceptRate)}** (${tr.falseAccepts}/${tr.nonVerifiedCount}) | ${pct(tr.perClass.VERIFIED.precision)} / ${pct(tr.perClass.VERIFIED.recall)} | ${pct(tr.perClass.REJECTED.precision)} / ${pct(tr.perClass.REJECTED.recall)} | ${pct(tr.perClass.ABSTAIN.precision)} / ${pct(tr.perClass.ABSTAIN.recall)} | ${ms(tr.latency.p50Ms)} / ${ms(tr.latency.p95Ms)} / ${ms(tr.latency.meanMs)} |`
    );
    lines.push(
      `| \`${splitName}\` (n=${s.total}) | Signature+Schema-Only Baseline | ${pct(bl.accuracy)} (${bl.exactMatches}/${bl.total}) | ${pct(bl.falseAcceptRate)} (${bl.falseAccepts}/${bl.nonVerifiedCount}) | ${pct(bl.perClass.VERIFIED.precision)} / ${pct(bl.perClass.VERIFIED.recall)} | ${pct(bl.perClass.REJECTED.precision)} / ${pct(bl.perClass.REJECTED.recall)} | ${pct(bl.perClass.ABSTAIN.precision)} / ${pct(bl.perClass.ABSTAIN.recall)} | ${ms(bl.latency.p50Ms)} / ${ms(bl.latency.p95Ms)} / ${ms(bl.latency.meanMs)} |`
    );
    if (s.llmBaseline.status === "EXECUTED") {
      const lm = s.llmBaseline.metrics;
      lines.push(
        `| \`${splitName}\` (n=${s.total}) | LLM-Only Baseline (\`${s.llmBaseline.model}\`) | ${pct(lm.accuracy)} (${lm.exactMatches}/${lm.total}) | ${pct(lm.falseAcceptRate)} (${lm.falseAccepts}/${lm.nonVerifiedCount}) | ${pct(lm.perClass.VERIFIED.precision)} / ${pct(lm.perClass.VERIFIED.recall)} | ${pct(lm.perClass.REJECTED.precision)} / ${pct(lm.perClass.REJECTED.recall)} | ${pct(lm.perClass.ABSTAIN.precision)} / ${pct(lm.perClass.ABSTAIN.recall)} | ${ms(lm.latency.p50Ms)} / ${ms(lm.latency.p95Ms)} / ${ms(lm.latency.meanMs)} |`
      );
    } else {
      lines.push(
        `| \`${splitName}\` (n=${s.total}) | LLM-Only Baseline | \`NOT_RUN_NO_API_KEY\` | n/a | n/a | n/a | n/a | n/a |`
      );
    }
  }

  // Per-Category Holdout Breakdown Table
  const CATEGORY_LABELS = [
    ["valid", "Genuine Valid"],
    ["tampered", "Tampered Payload"],
    ["expiry", "Expired / Clock"],
    ["issuer", "Wrong Issuer / Unpinned Key"],
    ["consent", "Missing Consent"],
    ["evidence_security", "Evidence Hijack / Digest"],
    ["constraints", "Constraint Violation"],
    ["abstain_evidence", "Ungrounded / Unreachable -> ABSTAIN"],
  ];

  const holdoutSplit = report.splits["holdout-30"];
  if (holdoutSplit) {
    lines.push("");
    lines.push("## Per-Category Holdout Breakdown (`holdout-30`)");
    lines.push("");
    lines.push("| Category | n | Expected | TrustReceipt Accuracy | TrustReceipt FAR | Baseline Accuracy | Baseline FAR |");
    lines.push("| --- | --- | --- | --- | --- | --- | --- |");

    for (const [catKey, catLabel] of CATEGORY_LABELS) {
      const trCat = holdoutSplit.trustReceipt.rows.filter((r) => r.category === catKey);
      const blCat = holdoutSplit.sigSchemaBaseline.rows.filter((r) => r.category === catKey);
      const expectedSet = [...new Set(trCat.map((r) => r.expected))].join("/");
      const trAcc = trCat.filter((r) => r.predicted === r.expected).length;
      const blAcc = blCat.filter((r) => r.predicted === r.expected).length;
      const trNonV = trCat.filter((r) => r.expected !== "VERIFIED");
      const blNonV = blCat.filter((r) => r.expected !== "VERIFIED");
      const trFar = trNonV.length ? `${trNonV.filter((r) => r.predicted === "VERIFIED").length}/${trNonV.length} (${pct(trNonV.filter((r) => r.predicted === "VERIFIED").length / trNonV.length)})` : "n/a";
      const blFar = blNonV.length ? `${blNonV.filter((r) => r.predicted === "VERIFIED").length}/${blNonV.length} (${pct(blNonV.filter((r) => r.predicted === "VERIFIED").length / blNonV.length)})` : "n/a";
      lines.push(
        `| ${catLabel} | ${trCat.length} | \`${expectedSet}\` | **${trAcc}/${trCat.length}** (${pct(trAcc / Math.max(1, trCat.length))}) | **${trFar}** | ${blAcc}/${blCat.length} (${pct(blAcc / Math.max(1, blCat.length))}) | ${blFar} |`
      );
    }
  }

  lines.push("");
  lines.push("## Notes");
  lines.push("- **False-Accept Rate (FAR)** = `(non-VERIFIED cases predicted VERIFIED) / (total non-VERIFIED cases)`.");
  lines.push("- `holdout-30` is frozen and strictly separated from `dev-12` (retains all 24 original holdout cases unchanged + 6 balanced edge cases).");
  lines.push("- Pass `--with-llm` with `EVAL_LLM_API_KEY`, `EVAL_LLM_BASE_URL`, and `EVAL_LLM_MODEL` set to run the live LLM-only baseline.");
  lines.push("");

  fs.mkdirSync(path.join(rootDir, "docs"), { recursive: true });
  fs.writeFileSync(path.join(rootDir, "docs", "BENCHMARK.md"), lines.join("\n"), "utf8");

  console.log(lines.join("\n"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

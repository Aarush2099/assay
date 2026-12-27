import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildBrowserVerifier } from "./build-browser-verifier.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

import {buildCase,verifySignatureSchemaOnlyBaseline} from "../apps/buyer/cases.js";
const CLASSES = ["VERIFIED", "REJECTED", "ABSTAIN"];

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

    // System 1: Assay Deterministic Verifier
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
    "# Assay Benchmark Results",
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
      `| \`${splitName}\` (n=${s.total}) | **Assay Deterministic** | **${pct(tr.accuracy)}** (${tr.exactMatches}/${tr.total}) | **${pct(tr.falseAcceptRate)}** (${tr.falseAccepts}/${tr.nonVerifiedCount}) | ${pct(tr.perClass.VERIFIED.precision)} / ${pct(tr.perClass.VERIFIED.recall)} | ${pct(tr.perClass.REJECTED.precision)} / ${pct(tr.perClass.REJECTED.recall)} | ${pct(tr.perClass.ABSTAIN.precision)} / ${pct(tr.perClass.ABSTAIN.recall)} | ${ms(tr.latency.p50Ms)} / ${ms(tr.latency.p95Ms)} / ${ms(tr.latency.meanMs)} |`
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
    lines.push("| Category | n | Expected | Assay Accuracy | Assay FAR | Baseline Accuracy | Baseline FAR |");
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

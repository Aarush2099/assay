import assert from "node:assert/strict";
import { startCluster } from "./dev-cluster.mjs";
import {
  DEFAULT_VENDOR_A_ORIGIN,
  DEFAULT_VENDOR_B_ORIGIN,
  acceptVerifiedOffer,
  setActiveConstraints,
  verifyVendorQuote,
  verifiedReceipts,
} from "../apps/buyer/site-actions.js";

const servers = startCluster();
await new Promise((r) => setTimeout(r, 400));

const results = [];

function record(label, rec, acceptRes, expectedVerdict, expectedAccepted, expectedError = "ACCEPTANCE_BLOCKED_UNVERIFIED_OR_EXPIRED") {
  const failedChecks = rec.receipt.checks
    .filter((c) => c.status !== "PASS")
    .map((c) => `${c.id}:${c.status}`);
  results.push({
    case: label,
    verdict: rec.receipt.verdict,
    accepted: acceptRes.accepted,
    acceptError: acceptRes.error || null,
    nonPassChecks: failedChecks,
    receiptDigest: rec.receipt.receiptDigestSha256.slice(0, 12) + "…",
  });
  assert.equal(rec.receipt.verdict, expectedVerdict, `${label}: expected verdict ${expectedVerdict}, got ${rec.receipt.verdict}`);
  assert.equal(acceptRes.accepted, expectedAccepted, `${label}: expected accepted=${expectedAccepted}, got ${acceptRes.accepted}`);
  if (!expectedAccepted) {
    assert.equal(acceptRes.error, expectedError, `${label}: expected exact error ${expectedError}, got ${acceptRes.error}`);
  }
}

try {
  const nowIso = "2026-12-26T12:00:00Z";
  const nowMs = Date.parse(nowIso);

  const defaultConstraints = {
    maxBudget: 2500,
    currency: "USD",
    minHeadcount: 80,
    requiredDietary: ["vegan"],
    requiredAccessibility: ["wheelchair_accessible"],
  };

  // 1. vendor-a authentic ($2,400 <= $2,500) -> VERIFIED, accept succeeds
  verifiedReceipts.clear();
  const aRec = await verifyVendorQuote({
    vendorOrigin: DEFAULT_VENDOR_A_ORIGIN,
    expectedOrigin: DEFAULT_VENDOR_A_ORIGIN,
    buyerConstraints: defaultConstraints,
    nowIso,
  });
  record("vendor-a / authentic ($2,500 budget)", aRec, await acceptVerifiedOffer(aRec.quoteId, defaultConstraints, nowMs), "VERIFIED", true);

  // 2. vendor-b modes at $2,500 budget
  const vbExpectations = [
    ["tampered", "REJECTED", false],
    ["expired", "REJECTED", false],
    ["wrong-issuer", "REJECTED", false],
    ["missing-consent", "REJECTED", false],
    ["ungrounded-claim", "ABSTAIN", false],
    ["unreachable-evidence", "ABSTAIN", false],
    ["valid", "REJECTED", false], // $2,650 > $2,500
  ];

  for (const [mode, expVerdict, expAccepted] of vbExpectations) {
    verifiedReceipts.clear();
    const rec = await verifyVendorQuote({
      vendorOrigin: DEFAULT_VENDOR_B_ORIGIN,
      expectedOrigin: DEFAULT_VENDOR_B_ORIGIN,
      fixtureMode: mode,
      buyerConstraints: defaultConstraints,
      nowIso,
    });
    record(`vendor-b / ${mode} ($2,500 budget)`, rec, await acceptVerifiedOffer(rec.quoteId, defaultConstraints, nowMs), expVerdict, expAccepted);
  }

  // Also confirm wrong-issuer specifically fails issuer_key_pinned when checked against vendor-a origin
  const wrongIssuerRes = await fetch(`${DEFAULT_VENDOR_B_ORIGIN}/quotes/wrong-issuer.json`);
  const wrongIssuerQuote = await wrongIssuerRes.json();
  verifiedReceipts.clear();
  const wiPinnedRec = await verifyVendorQuote({
    quote: wrongIssuerQuote,
    expectedOrigin: DEFAULT_VENDOR_A_ORIGIN,
    fixtureMode: "wrong-issuer",
    buyerConstraints: defaultConstraints,
    nowIso,
  });
  assert.equal(wiPinnedRec.receipt.verdict, "REJECTED");
  assert.equal(
    wiPinnedRec.receipt.checks.find((c) => c.id === "issuer_key_pinned")?.status,
    "FAIL",
    "wrong-issuer against vendor-a expectedOrigin must fail issuer_key_pinned"
  );

  // 3. vendor-b valid when budget raised to $3,000 ($2,650 <= $3,000) -> VERIFIED, accept succeeds
  const budget3k = { ...defaultConstraints, maxBudget: 3000 };
  verifiedReceipts.clear();
  const vbValid3k = await verifyVendorQuote({
    vendorOrigin: DEFAULT_VENDOR_B_ORIGIN,
    expectedOrigin: DEFAULT_VENDOR_B_ORIGIN,
    fixtureMode: "valid",
    buyerConstraints: budget3k,
    nowIso,
  });
  record("vendor-b / valid ($3,000 budget)", vbValid3k, await acceptVerifiedOffer(vbValid3k.quoteId, budget3k, nowMs), "VERIFIED", true);

  // 4. [Day 3 Regression] Stale-constraint acceptance bypass:
  //    verify vendor-b / valid at $3,000 (VERIFIED), then tighten active budget to $2,500 -> MUST fail with ACCEPTANCE_BLOCKED_CONSTRAINTS_CHANGED
  setActiveConstraints(defaultConstraints);
  const staleAcceptRes = await acceptVerifiedOffer(vbValid3k.quoteId, defaultConstraints, nowMs);
  record(
    "vendor-b / valid (stale $3k -> $2.5k)",
    vbValid3k,
    staleAcceptRes,
    "VERIFIED",
    false,
    "ACCEPTANCE_BLOCKED_CONSTRAINTS_CHANGED"
  );

  console.log("\n=== TRUSTRECEIPT E2E CROSS-ORIGIN VERIFICATION RESULTS ===");
  for (const r of results) {
    const checks = r.nonPassChecks.length ? ` [${r.nonPassChecks.join(", ")}]` : " [ALL PASS]";
    console.log(
      `${r.case.padEnd(39)} -> ${r.verdict.padEnd(8)} | accept=${String(r.accepted).padEnd(5)}${r.acceptError ? ` (${r.acceptError})` : ""}${checks} | digest=${r.receiptDigest}`
    );
  }
  console.log(`wrong-issuer vs vendor-a expectedOrigin -> ${wiPinnedRec.receipt.verdict} [issuer_key_pinned:${wiPinnedRec.receipt.checks.find((c) => c.id === "issuer_key_pinned")?.status}]`);
  console.log("\nE2E Result: PASS (all assertions succeeded)");
} finally {
  for (const s of servers) s.close();
}

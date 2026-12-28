import {mountProbe} from './peer.js';
import { boot } from "./runtime/index.js";
import {
  DEFAULT_VENDOR_A_ORIGIN,
  DEFAULT_VENDOR_B_ORIGIN,
  acceptVerifiedOffer,
  setActiveConstraints,
  verifyVendorQuote,
} from "./site-actions.js";

import {certificate, trace, fingerprint, inspect, setup} from "./bench.js";
const qp = new URLSearchParams(location.search);
const VENDOR_A_ORIGIN = (qp.get("vendorA") || DEFAULT_VENDOR_A_ORIGIN).replace(/\/$/, "");
const VENDOR_B_ORIGIN = (qp.get("vendorB") || DEFAULT_VENDOR_B_ORIGIN).replace(/\/$/, "");

const statusEl = document.querySelector("#assistant-status");
const deskStatusEl = document.querySelector("#desk-status");
const cardsEl = document.querySelector("#comparison-cards");
const runBtn = document.querySelector("#run-verification");
const maxBudgetEl = document.querySelector("#constraint-budget");
const minHeadcountEl = document.querySelector("#constraint-headcount");
const reqVeganEl = document.querySelector("#constraint-vegan");
const reqAccessEl = document.querySelector("#constraint-access");
const vendorBModeEl = document.querySelector("#vendor-b-mode");

const latestBySlot = new Map();

function readConstraints() {
  const requiredDietary = [];
  if (reqVeganEl?.checked) requiredDietary.push("vegan");
  const requiredAccessibility = [];
  if (reqAccessEl?.checked) requiredAccessibility.push("wheelchair_accessible");
  return {
    maxBudget: Number(maxBudgetEl?.value || 2500),
    currency: "USD",
    minHeadcount: Number(minHeadcountEl?.value || 80),
    requiredDietary,
    requiredAccessibility,
  };
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function downloadJson(filename, payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderCard(slotTitle, record) {
  const { quote, receipt, expectedOrigin, fixtureMode } = record;
  const ok = receipt.verdict === "VERIFIED";
  const e = escapeHtml;
  const total = quote?.offer?.totalPrice;
  const vendor = slotTitle.split(" (")[0];
  const rows = receipt.checks.map(c => {
    const link = /^https?:\/\//i.test(c.evidenceRef || "")
      ? `<a href="${e(c.evidenceRef)}" target="_blank" rel="noopener noreferrer">Evidence ↗</a>` : "";
    return `<div class="${e(c.status)}">
      <details ${c.status === "FAIL" ? "open" : ""}><summary>${e(c.id)}</summary><p>${e(c.reason)}</p>${inspect(record,c)}</details>
      <span>${link}</span><b>${e(c.status)}</b></div>`;
  }).join("");
  const blocked = receipt.verdict === "ABSTAIN" ? "Evidence is incomplete" : "Verification failed";
  const origin = /^https?:\/\//i.test(expectedOrigin) ? expectedOrigin : "#";
  return `<article>
    <div class="identity">
      <div><h3>${e(vendor)} <span class="ref">/ ${e(fixtureMode)}</span></h3>
        <a href="${e(origin)}" target="_blank" rel="noopener noreferrer">${e(expectedOrigin)} ↗</a></div>
      ${fingerprint(receipt)}<span class="stamp" data-verdict="${e(receipt.verdict)}">${e(receipt.verdict)}</span>
    </div>
    <div class="amounts">
      <div><strong>${total ? "$" + e(total.amount.toLocaleString("en-US")) : "—"}</strong> ${e(total?.currency)}</div>
      <div><small>Guests</small>${e(quote?.offer?.headcount)}</div>
      <div><small>Expires / UTC</small>${e(quote?.expiresAt)}</div>
    </div>
    <div class="ledger">${rows}</div>
    <details class="hash"><summary>SHA-256 · ${e(receipt.receiptDigestSha256)}</summary>
      <p>Quote · ${e(quote?.quoteId)}<br>Issuer · ${e(quote?.issuer?.origin)}</p>
      <pre>${e(JSON.stringify(receipt,null,2))}</pre>
    </details>
    <div class="actions">
      <button type="button" class="btn-accept ${ok ? "primary" : ""}" data-quote-id="${e(quote?.quoteId)}" ${ok ? "" : "disabled"}>Accept Verified Offer</button>
      <button type="button" class="btn-export" data-slot="${e(slotTitle)}">Export Assay Receipt (.json)</button>
      <button class="printReceipt" data-slot="${e(slotTitle)}">Print / Save PDF Certificate</button>
    </div>
    <div class="block">${ok ? "Confirmation required. No payment is sent." : e(blocked) + ". Acceptance blocked."}</div>
  </article>`;
}

function renderAll() {
  if (!cardsEl) return;
  if (latestBySlot.size === 0) {
    cardsEl.innerHTML = `<div class="panel empty"><span class="label">01 / Authentic</span><h3>Vendor A</h3><p>Check a signed offer against the menu and venue access record.</p></div><div class="panel empty"><span class="label">02 / Test harness</span><h3>Vendor B</h3><p>Compare a second offer using the selected fixture. Open a check to inspect its reasoning.</p></div>`;
    return;
  }
  const html = [];
  for (const [slotTitle, record] of [...latestBySlot.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    html.push(renderCard(slotTitle, record));
  }
  cardsEl.innerHTML = html.join("");

  cardsEl.querySelectorAll(".btn-accept").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const quoteId = btn.getAttribute("data-quote-id");
      const currentConstraints = readConstraints();
      const ok = window.confirm(
        `Confirm irreversible action: Accept verified catering offer "${quoteId}"?\n\nNo payment is sent in this demo.`
      );
      if (!ok) {
        if (deskStatusEl) deskStatusEl.textContent = `Acceptance cancelled by user for ${quoteId}.`;
        return;
      }
      const res = await acceptVerifiedOffer(quoteId, currentConstraints);
      if (deskStatusEl) {
        deskStatusEl.textContent = res.accepted
          ? `ACCEPTED (demo): ${quoteId} · receipt ${res.receiptDigestSha256}`
          : `BLOCKED (${res.error}): ${res.reason}`;
      }
    });
  });

  cardsEl.querySelectorAll(".printReceipt").forEach(btn => {
    btn.onclick = () => {
      const rec = latestBySlot.get(btn.dataset.slot)
      const evidence = (rec.trace || []).filter(item => item.url.startsWith(rec.expectedOrigin + "/evidence/"))
      certificate(rec.receipt, rec.expectedOrigin, rec.verifiedAt, evidence)
    }
  })
  cardsEl.querySelectorAll(".btn-export").forEach((btn) => {
    btn.addEventListener("click", () => {
      const slot = btn.getAttribute("data-slot");
      const record = latestBySlot.get(slot);
      if (!record) return;
      downloadJson(`assay-receipt-${record.quoteId}.json`, {
        schemaVersion: "1.0.0",
        exportedAt: new Date().toISOString(),
        expectedOrigin: record.expectedOrigin,
        fixtureMode: record.fixtureMode,
        buyerConstraints: record.buyerConstraints,
        quote: record.quote,
        receipt: record.receipt,
      });
    });
  });
}

async function runCrossOriginVerification() {
  const buyerConstraints = readConstraints();
  const vendorBMode = vendorBModeEl?.value || "tampered";
  if (runBtn) runBtn.disabled = true;
  if (deskStatusEl) deskStatusEl.textContent = "Fetching live cross-origin quotes, pinned keys, and raw evidence bytes…";
  try {
    const request = trace(VENDOR_A_ORIGIN);
    const [aRec, bRec] = await Promise.all([
      verifyVendorQuote({ request,
        vendorOrigin: VENDOR_A_ORIGIN,
        expectedOrigin: VENDOR_A_ORIGIN,
        buyerConstraints,
      }),
      verifyVendorQuote({ request,
        vendorOrigin: VENDOR_B_ORIGIN,
        expectedOrigin: VENDOR_B_ORIGIN,
        fixtureMode: vendorBMode,
        buyerConstraints,
      }),
    ]);
    latestBySlot.set("Vendor A (Authentic)", aRec);
    latestBySlot.set("Vendor B (Adversarial / Test)", bRec);
    renderAll();
    if (deskStatusEl) {
      deskStatusEl.textContent = `Done: Vendor A = ${aRec.receipt.verdict} · Vendor B (${vendorBMode}) = ${bRec.receipt.verdict}`;
    }
  } catch (err) {
    if (deskStatusEl) deskStatusEl.textContent = `Verification error: ${err.message}`;
  } finally {
    if (runBtn) runBtn.disabled = false;
  }
}

window.addEventListener("trustreceipt:updated", (ev) => {
  const record = ev.detail;
  if (!record) return;
  const slot = record.expectedOrigin === VENDOR_A_ORIGIN
    ? "Vendor A (Authentic)"
    : "Vendor B (Adversarial / Test)";
  latestBySlot.set(slot, record);
  renderAll();
});

for (const el of [maxBudgetEl, minHeadcountEl, reqVeganEl, reqAccessEl]) {
  el?.addEventListener("change", () => setActiveConstraints(readConstraints()));
}

if (runBtn) {
  runBtn.addEventListener("click", runCrossOriginVerification);
}
renderAll();
setup(VENDOR_A_ORIGIN,readConstraints);
mountProbe(VENDOR_A_ORIGIN,VENDOR_B_ORIGIN);

// Boot the Open Agentic Web reference browser runtime (preserves Stage 1 conformance).
const siteBase = new URL("./", import.meta.url).href;
boot("#agent-app", {
  originUrl: siteBase,
  sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
})
  .then(({ engine }) => {
    // Keep the published manifest and protocol identity intact.
    const root = document.getElementById("agent-app");
    const labelRuntime = () => {
      for (const el of root.querySelectorAll(".ns-title,.ns-aname,.ns-devtoggle")) {
        if (el.textContent === "TrustReceipt Buyer Organizer") el.textContent = "Assay Buyer Organizer";
        if (el.textContent === "⚙ Developer") el.textContent = "Developer";
      }
    };
    labelRuntime();
    new MutationObserver(labelRuntime).observe(root, { childList: true, subtree: true });
    if (statusEl) {
      statusEl.textContent = engine.byokKey
        ? "Assistant ready."
        : "Assistant needs your AI provider key. Add it in AI model settings below.";
    }
  })
  .catch((err) => {
    if (statusEl) statusEl.textContent = "Assistant failed to load.";
    console.error("Assistant startup failed", err);
  });

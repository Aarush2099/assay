import { boot } from "./runtime/index.js";
import {
  DEFAULT_VENDOR_A_ORIGIN,
  DEFAULT_VENDOR_B_ORIGIN,
  acceptVerifiedOffer,
  setActiveConstraints,
  verifyVendorQuote,
} from "./site-actions.js";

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

function verdictStyle(verdict) {
  if (verdict === "VERIFIED") return { bg: "#dcfce7", fg: "#166534", border: "#16a34a" };
  if (verdict === "ABSTAIN") return { bg: "#fef3c7", fg: "#92400e", border: "#d97706" };
  return { bg: "#fee2e2", fg: "#991b1b", border: "#dc2626" };
}

function checkColor(status) {
  if (status === "PASS") return "#166534";
  if (status === "UNVERIFIED" || status === "WARN") return "#92400e";
  return "#991b1b";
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
  const vs = verdictStyle(receipt.verdict);
  const isVerified = receipt.verdict === "VERIFIED";
  const price = quote?.offer?.totalPrice
    ? `$${quote.offer.totalPrice.amount.toLocaleString()} ${quote.offer.totalPrice.currency}`
    : "N/A";
  const headcount = quote?.offer?.headcount ?? "N/A";
  const cardId = `card-${slotTitle.replace(/[^a-z0-9]/gi, "-").toLowerCase()}`;

  const rowsHtml = receipt.checks
    .map((c) => {
      const refHtml = c.evidenceRef
        ? ` <a href="${escapeHtml(c.evidenceRef)}" target="_blank" rel="noopener noreferrer" style="font-size:12px;word-break:break-all">[evidence]</a>`
        : "";
      return `
        <tr>
          <td style="padding:6px 8px;border-top:1px solid #e5e7eb;font-family:monospace;font-size:12px;vertical-align:top">${escapeHtml(c.id)}</td>
          <td style="padding:6px 8px;border-top:1px solid #e5e7eb;font-weight:700;font-size:12px;color:${checkColor(c.status)};vertical-align:top">${escapeHtml(c.status)}</td>
          <td style="padding:6px 8px;border-top:1px solid #e5e7eb;font-size:12px">${escapeHtml(c.reason)}${refHtml}</td>
        </tr>`;
    })
    .join("");

  return `
    <article id="${cardId}" style="border:2px solid ${vs.border};border-radius:10px;padding:16px;background:#ffffff;display:flex;flex-direction:column;gap:12px">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
        <div>
          <h3 style="margin:0;font-size:18px">${escapeHtml(slotTitle)}</h3>
          <div style="font-size:12px;color:#4b5563">
            Expected origin: <code>${escapeHtml(expectedOrigin)}</code> · Mode: <code>${escapeHtml(fixtureMode)}</code>
          </div>
          <div style="font-size:12px;color:#4b5563">
            Claimed issuer: <code>${escapeHtml(quote?.issuer?.origin ?? "missing")}</code> · Quote ID: <code>${escapeHtml(quote?.quoteId ?? "unknown")}</code>
          </div>
        </div>
        <span data-verdict="${escapeHtml(receipt.verdict)}" style="background:${vs.bg};color:${vs.fg};border:1px solid ${vs.border};padding:4px 12px;border-radius:999px;font-weight:700;font-size:13px">${escapeHtml(receipt.verdict)}</span>
      </div>
      <div style="display:flex;gap:16px;flex-wrap:wrap;font-size:14px">
        <span><strong>Price:</strong> ${escapeHtml(price)}</span>
        <span><strong>Headcount:</strong> ${escapeHtml(headcount)}</span>
        <span><strong>Expires:</strong> <code>${escapeHtml(quote?.expiresAt ?? "missing")}</code></span>
      </div>
      <div style="overflow-x:auto">
        <table style="width:100%;border-collapse:collapse">
          <thead>
            <tr style="text-align:left;font-size:11px;text-transform:uppercase;color:#6b7280">
              <th style="padding:4px 8px">Check</th>
              <th style="padding:4px 8px">Status</th>
              <th style="padding:4px 8px">Deterministic Reason &amp; Evidence</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
      <div style="font-size:11px;color:#4b5563;word-break:break-all">
        <strong>receiptDigestSha256:</strong> <code>${escapeHtml(receipt.receiptDigestSha256)}</code>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:auto">
        <button type="button" class="btn-accept" data-quote-id="${escapeHtml(quote?.quoteId ?? "")}" ${isVerified ? "" : "disabled"}
          style="padding:8px 14px;border-radius:6px;border:1px solid ${isVerified ? "#15803d" : "#d1d5db"};background:${isVerified ? "#16a34a" : "#e5e7eb"};color:${isVerified ? "#ffffff" : "#6b7280"};font-weight:600;cursor:${isVerified ? "pointer" : "not-allowed"}">
          ${isVerified ? "Accept Verified Offer" : "Accept Offer (Blocked)"}
        </button>
        <button type="button" class="btn-export" data-slot="${escapeHtml(slotTitle)}"
          style="padding:8px 14px;border-radius:6px;border:1px solid #374151;background:#ffffff;color:#111827;font-weight:600;cursor:pointer">
          Export TrustReceipt JSON
        </button>
      </div>
    </article>`;
}

function renderAll() {
  if (!cardsEl) return;
  if (latestBySlot.size === 0) {
    cardsEl.innerHTML = `<p style="color:#4b5563">Click <strong>Run Cross-Origin Verification</strong> to fetch live quotes from Vendor A and Vendor B and verify them deterministically in your browser.</p>`;
    return;
  }
  const html = [];
  for (const [slotTitle, record] of latestBySlot.entries()) {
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

  cardsEl.querySelectorAll(".btn-export").forEach((btn) => {
    btn.addEventListener("click", () => {
      const slot = btn.getAttribute("data-slot");
      const record = latestBySlot.get(slot);
      if (!record) return;
      downloadJson(`trustreceipt-${record.quoteId}.json`, {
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
    const [aRec, bRec] = await Promise.all([
      verifyVendorQuote({
        vendorOrigin: VENDOR_A_ORIGIN,
        expectedOrigin: VENDOR_A_ORIGIN,
        buyerConstraints,
      }),
      verifyVendorQuote({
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

// Boot the Open Agentic Web reference browser runtime (preserves Stage 1 conformance).
const siteBase = new URL("./", import.meta.url).href;
boot("#agent-app", {
  originUrl: siteBase,
  sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
})
  .then(({ engine }) => {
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

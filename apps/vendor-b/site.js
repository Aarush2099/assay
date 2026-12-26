import { boot } from "./runtime/index.js";
import { fetchFixtureQuote } from "./site-actions.js";

const status = document.querySelector("#assistant-status");
const modeSelect = document.querySelector("#fixture-mode");
const previewEl = document.querySelector("#fixture-preview");
const siteBase = new URL("./", import.meta.url).href;

async function refreshPreview() {
  if (!previewEl || !modeSelect) return;
  try {
    const { mode, quote } = await fetchFixtureQuote(modeSelect.value);
    previewEl.textContent = JSON.stringify({ mode, quoteId: quote.quoteId, totalPrice: quote.offer?.totalPrice, expiresAt: quote.expiresAt, issuerOrigin: quote.issuer?.origin }, null, 2);
  } catch (err) {
    previewEl.textContent = String(err);
  }
}

if (modeSelect) {
  const qp = new URLSearchParams(location.search).get("mode");
  if (qp) modeSelect.value = qp;
  modeSelect.addEventListener("change", refreshPreview);
  refreshPreview();
}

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
    if (status) {
      status.textContent = engine.byokKey
        ? "Assistant ready."
        : "Assistant needs your AI provider key. Add it in AI model settings below.";
    }
  })
  .catch((err) => {
    if (status) status.textContent = "Assistant failed to load.";
    console.error("Assistant startup failed", err);
  });

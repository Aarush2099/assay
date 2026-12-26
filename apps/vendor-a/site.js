import { boot } from "./runtime/index.js";

const status = document.querySelector("#assistant-status");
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

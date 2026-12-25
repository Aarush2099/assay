import { boot } from "./runtime/index.js";

const status = document.querySelector("#assistant-status");
const siteBase = new URL("./", import.meta.url).href;

boot("#agent-app", {
  originUrl: siteBase,
  sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
})
  .then(({ engine }) => {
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

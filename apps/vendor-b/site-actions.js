const BASE_URL = new URL("./", import.meta.url);
const VALID_MODES = [
  "valid",
  "tampered",
  "expired",
  "missing-consent",
  "ungrounded-claim",
  "wrong-issuer",
  "unreachable-evidence",
];

function resolveFixtureMode(argMode) {
  if (argMode && VALID_MODES.includes(argMode)) return argMode;
  if (typeof document !== "undefined") {
    const sel = document.querySelector("#fixture-mode");
    if (sel && VALID_MODES.includes(sel.value)) return sel.value;
  }
  if (typeof location !== "undefined") {
    const q = new URLSearchParams(location.search).get("mode");
    if (q && VALID_MODES.includes(q)) return q;
  }
  return "tampered";
}

export async function fetchFixtureQuote(mode) {
  const chosen = resolveFixtureMode(mode);
  const quoteUrl = new URL(`./quotes/${chosen}.json`, BASE_URL).href;
  const res = await fetch(quoteUrl, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Failed to fetch fixture quote (${res.status}) from ${quoteUrl}`);
  }
  return { mode: chosen, quote: await res.json() };
}

export function registerActions(actions) {
  actions.register({
    name: "generate_fixture_quote",
    description: "Fetch and return a real Ed25519-signed Vendor B catering quote in the selected test fixture mode.",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: {
        fixtureMode: {
          type: "string",
          enum: VALID_MODES,
          description: "Fixture fault mode to return",
        },
      },
      additionalProperties: false,
    },
    execute: async (args) => {
      const { mode, quote } = await fetchFixtureQuote(args?.fixtureMode);
      return {
        ok: true,
        origin: new URL("./", BASE_URL).origin,
        agentId: quote.issuer?.agentId ?? "vendor-b-catering",
        fixtureMode: mode,
        quote,
      };
    },
  });
}

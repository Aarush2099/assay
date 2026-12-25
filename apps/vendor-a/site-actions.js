const BASE_URL = new URL("./", import.meta.url);

async function fetchAuthenticQuote() {
  const quoteUrl = new URL("./quotes/authentic.json", BASE_URL).href;
  const res = await fetch(quoteUrl, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Failed to fetch authentic quote (${res.status}) from ${quoteUrl}`);
  }
  return res.json();
}

export function registerActions(actions) {
  actions.register({
    name: "generate_signed_quote",
    description: "Fetch and return the real Ed25519-signed Vendor A catering quote grounded in published evidence pages.",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: {
        headcount: { type: "integer", description: "Optional requested guest headcount" },
      },
      additionalProperties: false,
    },
    execute: async () => {
      const quote = await fetchAuthenticQuote();
      const evidenceUrls = [
        ...(quote.offer?.dietary ?? []).map((d) => d.evidenceUrl).filter(Boolean),
        ...(quote.offer?.accessibility ?? []).map((a) => a.evidenceUrl).filter(Boolean),
      ];
      return {
        ok: true,
        origin: quote.issuer.origin,
        agentId: quote.issuer.agentId,
        quote,
        evidenceUrls,
      };
    },
  });
}

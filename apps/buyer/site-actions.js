export function registerActions(actions) {
  actions.register({
    name: "verify_vendor_quote",
    description: "Run deterministic TrustReceipt verification on a vendor quote against buyer constraints.",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: {
        vendorOrigin: { type: "string", description: "Expected vendor origin URL" },
        maxBudget: { type: "number", description: "Maximum budget in USD" },
        headcount: { type: "integer", description: "Required headcount" },
      },
      additionalProperties: false,
    },
    execute: async (args) => ({
      ok: true,
      verdict: "ABSTAIN",
      reason: "Provide a signed quote payload and reachable pinned origin keys for verification.",
      checkedOrigin: args.vendorOrigin || "http://localhost:4101",
    }),
  });

  actions.register({
    name: "accept_verified_offer",
    description: "Accept a verified catering offer. Irreversible; requires explicit user confirmation.",
    effect: "irreversible",
    inputSchema: {
      type: "object",
      properties: {
        quoteId: { type: "string", description: "ID of the verified quote to accept" },
      },
      required: ["quoteId"],
      additionalProperties: false,
    },
    execute: async (args) => ({
      ok: true,
      acceptedQuoteId: args.quoteId,
      status: "accepted_demo",
    }),
  });
}

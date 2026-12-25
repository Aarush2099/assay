export function registerActions(actions) {
  actions.register({
    name: "generate_signed_quote",
    description: "Generate a grounded Vendor A catering quote referencing published evidence pages.",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: {
        headcount: { type: "integer", description: "Guest headcount" },
      },
      additionalProperties: false,
    },
    execute: async (args) => ({
      ok: true,
      origin: "http://localhost:4101",
      agentId: "vendor-a-catering",
      headcount: args.headcount || 80,
      totalPrice: { amount: 2400, currency: "USD" },
      evidenceUrls: [
        "http://localhost:4101/evidence/menu-2026.json",
        "http://localhost:4101/evidence/venue-access.json",
      ],
    }),
  });
}

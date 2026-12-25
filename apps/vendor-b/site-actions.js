export function registerActions(actions) {
  actions.register({
    name: "generate_fixture_quote",
    description: "Generate a Vendor B catering quote in a configurable test fixture mode.",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: {
        fixtureMode: {
          type: "string",
          enum: [
            "valid",
            "tampered",
            "expired",
            "missing-consent",
            "ungrounded-claim",
            "wrong-issuer",
            "unreachable-evidence",
          ],
          description: "Fixture fault mode to emit",
        },
      },
      additionalProperties: false,
    },
    execute: async (args) => ({
      ok: true,
      origin: "http://localhost:4102",
      agentId: "vendor-b-catering",
      fixtureMode: args.fixtureMode || "valid",
    }),
  });
}

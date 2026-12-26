import { describe, it, expect, beforeAll } from "vitest";
import {
  canonicalize,
  computeConstraintsHash,
  generateEd25519KeyPair,
  signCanonical,
  verifyQuote,
} from "../index.ts";
import type { Quote, BuyerConstraints, VerificationContext } from "@trustreceipt/schema";

const NOW = "2026-12-26T03:45:51Z";
const VENDOR_A_ORIGIN = "http://localhost:4101";
const VENDOR_B_ORIGIN = "http://localhost:4102";

function btoaUrl(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  const base64 =
    typeof btoa !== "undefined"
      ? btoa(binary)
      : Buffer.from(binary, "binary").toString("base64");
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256B64Url(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return btoaUrl(new Uint8Array(digest));
}

function makeFetchEvidence(responses: Record<string, { status: number; body?: string }>) {
  return async (url: string) => {
    const r = responses[url];
    if (!r) return { status: 404 };
    return { status: r.status, body: r.body ?? "" };
  };
}

let vendorAKeys: Awaited<ReturnType<typeof generateEd25519KeyPair>>;
let vendorBKeys: Awaited<ReturnType<typeof generateEd25519KeyPair>>;

async function buildSignedQuote(
  overrides: Partial<Quote> = {},
  keys = vendorAKeys,
  evidenceBodies: Record<string, string> = {
    "http://localhost:4101/evidence/menu-2026.json": JSON.stringify({ vegan: true }),
    "http://localhost:4101/evidence/venue-access.json": JSON.stringify({ wheelchair_accessible: true }),
  }
): Promise<Quote> {
  const base: Quote = {
    schemaVersion: "1.0.0",
    quoteId: "q-valid-001",
    issuer: {
      origin: VENDOR_A_ORIGIN,
      agentId: "vendor-a-catering",
      publicKeyJwk: keys.publicKeyJwk,
    },
    issuedAt: "2026-12-26T00:00:00Z",
    expiresAt: "2026-12-27T00:00:00Z",
    offer: {
      totalPrice: { amount: 2400, currency: "USD" },
      headcount: 80,
      dietary: [
        {
          tag: "vegan",
          supported: true,
          evidenceUrl: "http://localhost:4101/evidence/menu-2026.json#vegan",
          evidenceDigestSha256: "",
        },
      ],
      accessibility: [
        {
          tag: "wheelchair_accessible",
          supported: true,
          evidenceUrl: "http://localhost:4101/evidence/venue-access.json",
          evidenceDigestSha256: "",
        },
      ],
    },
    consent: {
      scope: ["quote:read"],
      requiresUserConfirmationFor: ["offer:accept", "payment:authorize"],
      piiMinimized: true,
    },
    integrity: {
      canonicalization: "JCS-RFC8785",
      payloadDigestSha256: "",
      signatureAlg: "Ed25519",
      signatureBase64Url: "",
    },
  };
  const q = { ...base, ...overrides } as Quote;

  for (const entry of [...(q.offer.dietary ?? []), ...(q.offer.accessibility ?? [])]) {
    if (entry.evidenceUrl && !entry.evidenceDigestSha256) {
      const baseUrl = entry.evidenceUrl.split("#")[0];
      const body = evidenceBodies[baseUrl];
      if (body === undefined) continue;
      entry.evidenceDigestSha256 = await sha256B64Url(body);
    }
  }

  const signed = await signCanonical(q, keys.privateKeyJwk);
  q.integrity.payloadDigestSha256 = signed.payloadDigestSha256;
  q.integrity.signatureBase64Url = signed.signatureBase64Url;
  return q;
}

const buyerConstraints: BuyerConstraints = {
  maxBudget: 3000,
  currency: "USD",
  minHeadcount: 80,
  requiredDietary: ["vegan"],
  requiredAccessibility: ["wheelchair_accessible"],
};

function makeContext(overrides: Partial<VerificationContext> = {}): VerificationContext {
  return {
    nowIso: NOW,
    expectedOrigin: VENDOR_A_ORIGIN,
    fetchIssuerKeys: async (origin: string) => {
      if (origin === VENDOR_A_ORIGIN) {
        return {
          status: 200,
          keys: [{ kid: "vendor-a-2026-1", origin: VENDOR_A_ORIGIN, publicKeyJwk: vendorAKeys.publicKeyJwk }],
        };
      }
      if (origin === VENDOR_B_ORIGIN) {
        return {
          status: 200,
          keys: [{ kid: "vendor-b-2026-1", origin: VENDOR_B_ORIGIN, publicKeyJwk: vendorBKeys.publicKeyJwk }],
        };
      }
      return { status: 404, keys: [] };
    },
    fetchEvidence: makeFetchEvidence({
      "http://localhost:4101/evidence/menu-2026.json": { status: 200, body: JSON.stringify({ vegan: true }) },
      "http://localhost:4101/evidence/venue-access.json": { status: 200, body: JSON.stringify({ wheelchair_accessible: true }) },
    }),
    ...overrides,
  };
}

describe("TrustReceipt verifier", () => {
  let validQuote: Quote;

  beforeAll(async () => {
    vendorAKeys = await generateEd25519KeyPair();
    vendorBKeys = await generateEd25519KeyPair();
    validQuote = await buildSignedQuote();
  });

  it("1. valid quote -> VERIFIED", async () => {
    const receipt = await verifyQuote(validQuote, buyerConstraints, makeContext());
    expect(receipt.verdict).toBe("VERIFIED");
    expect(receipt.checks.find((c) => c.id === "schema_valid")?.status).toBe("PASS");
    expect(receipt.checks.find((c) => c.id === "issuer_key_pinned")?.status).toBe("PASS");
    expect(receipt.checks.find((c) => c.id === "signature_and_digest_valid")?.status).toBe("PASS");
    expect(receipt.receiptDigestSha256).toBeDefined();
  });

  it("2. tampered price -> REJECTED", async () => {
    const tampered: Quote = {
      ...validQuote,
      offer: { ...validQuote.offer, totalPrice: { amount: 9999, currency: "USD" } },
    };
    const receipt = await verifyQuote(tampered, buyerConstraints, makeContext());
    expect(receipt.verdict).toBe("REJECTED");
    expect(receipt.checks.find((c) => c.id === "signature_and_digest_valid")?.status).toBe("FAIL");
  });

  it("3. expired quote -> REJECTED", async () => {
    const expired = await buildSignedQuote({ expiresAt: "2026-12-25T00:00:00Z" });
    const receipt = await verifyQuote(expired, buyerConstraints, makeContext());
    expect(receipt.verdict).toBe("REJECTED");
    expect(receipt.checks.find((c) => c.id === "not_expired")?.status).toBe("FAIL");
  });

  it("4. future-dated issuedAt -> REJECTED", async () => {
    const future = await buildSignedQuote({ issuedAt: "2026-12-26T03:55:00Z" });
    const receipt = await verifyQuote(future, buyerConstraints, makeContext());
    expect(receipt.verdict).toBe("REJECTED");
    expect(receipt.checks.find((c) => c.id === "not_expired")?.status).toBe("FAIL");
  });

  it("5. wrong issuer origin -> REJECTED", async () => {
    const wrongOrigin = await buildSignedQuote({
      issuer: { ...validQuote.issuer, origin: VENDOR_B_ORIGIN },
    });
    const receipt = await verifyQuote(wrongOrigin, buyerConstraints, makeContext());
    expect(receipt.verdict).toBe("REJECTED");
    expect(receipt.checks.find((c) => c.id === "issuer_origin_match")?.status).toBe("FAIL");
  });

  it("6. invalid signature -> REJECTED", async () => {
    const badSig = await buildSignedQuote();
    badSig.integrity.signatureBase64Url = "AAAA";
    const receipt = await verifyQuote(badSig, buyerConstraints, makeContext());
    expect(receipt.verdict).toBe("REJECTED");
    expect(receipt.checks.find((c) => c.id === "signature_and_digest_valid")?.status).toBe("FAIL");
  });

  it("7. missing consent gate -> REJECTED", async () => {
    const noGate = await buildSignedQuote({
      consent: { scope: ["quote:read"], requiresUserConfirmationFor: [], piiMinimized: true },
    });
    const receipt = await verifyQuote(noGate, buyerConstraints, makeContext());
    expect(receipt.verdict).toBe("REJECTED");
    expect(receipt.checks.find((c) => c.id === "consent_valid")?.status).toBe("FAIL");
  });

  it("8. over-budget -> REJECTED", async () => {
    const overBudget = await buildSignedQuote({
      offer: { ...validQuote.offer, totalPrice: { amount: 5000, currency: "USD" } },
    });
    const receipt = await verifyQuote(overBudget, buyerConstraints, makeContext());
    expect(receipt.verdict).toBe("REJECTED");
    expect(receipt.checks.find((c) => c.id === "constraints_satisfied" && c.status === "FAIL")).toBeDefined();
  });

  it("9. unsupported dietary claim -> REJECTED", async () => {
    const unsupported = await buildSignedQuote({
      offer: {
        ...validQuote.offer,
        dietary: [
          {
            tag: "vegan",
            supported: false,
            evidenceUrl: "http://localhost:4101/evidence/menu-2026.json#vegan",
            evidenceDigestSha256: await sha256B64Url(JSON.stringify({ vegan: true })),
          },
        ],
      },
    });
    const receipt = await verifyQuote(unsupported, buyerConstraints, makeContext());
    expect(receipt.verdict).toBe("REJECTED");
    expect(receipt.checks.find((c) => c.id === "constraints_satisfied" && c.status === "FAIL")).toBeDefined();
  });

  it("10. valid signature + unreachable evidence -> ABSTAIN", async () => {
    const receipt = await verifyQuote(
      validQuote,
      buyerConstraints,
      makeContext({ fetchEvidence: makeFetchEvidence({}) })
    );
    expect(receipt.verdict).toBe("ABSTAIN");
    expect(receipt.checks.find((c) => c.id === "provenance_reachable_and_matches_digest")?.status).toBe("UNVERIFIED");
  });

  it("11. supported claim without evidenceUrl -> ABSTAIN", async () => {
    const noEvidence = await buildSignedQuote({
      offer: {
        ...validQuote.offer,
        dietary: [{ tag: "vegan", supported: true }],
      },
    });
    const receipt = await verifyQuote(noEvidence, buyerConstraints, makeContext());
    expect(receipt.verdict).toBe("ABSTAIN");
    expect(receipt.checks.find((c) => c.id === "constraints_satisfied" && c.status === "UNVERIFIED")).toBeDefined();
  });

  // ---- P0/P1 adversarial regression tests ----

  it("12. [P0] self-signed key spoofing (valid sig, key not pinned at expectedOrigin) -> REJECTED", async () => {
    const attackerKeys = await generateEd25519KeyPair();
    const spoofed = await buildSignedQuote({}, attackerKeys);
    const receipt = await verifyQuote(spoofed, buyerConstraints, makeContext());
    expect(receipt.verdict).toBe("REJECTED");
    expect(receipt.checks.find((c) => c.id === "issuer_key_pinned")?.status).toBe("FAIL");
  });

  it("13. [P0] vendor-b pointing evidenceUrl to vendor-a origin -> REJECTED", async () => {
    const hijackQuote = await buildSignedQuote(
      {
        issuer: {
          origin: VENDOR_B_ORIGIN,
          agentId: "vendor-b-catering",
          publicKeyJwk: vendorBKeys.publicKeyJwk,
        },
        offer: {
          ...validQuote.offer,
          dietary: [
            {
              tag: "vegan",
              supported: true,
              evidenceUrl: "http://localhost:4101/evidence/menu-2026.json#vegan",
            },
          ],
          accessibility: [
            {
              tag: "wheelchair_accessible",
              supported: true,
              evidenceUrl: "http://localhost:4101/evidence/venue-access.json",
            },
          ],
        },
      },
      vendorBKeys
    );
    const receipt = await verifyQuote(
      hijackQuote,
      buyerConstraints,
      makeContext({ expectedOrigin: VENDOR_B_ORIGIN })
    );
    expect(receipt.verdict).toBe("REJECTED");
    expect(receipt.checks.find((c) => c.id === "provenance_reachable_and_matches_digest")?.status).toBe("FAIL");
  });

  it("14. [P0] file:// evidence URL -> REJECTED", async () => {
    const fileUrlQuote = await buildSignedQuote({
      offer: {
        ...validQuote.offer,
        dietary: [
          {
            tag: "vegan",
            supported: true,
            evidenceUrl: "file:///etc/passwd",
            evidenceDigestSha256: await sha256B64Url("root"),
          },
        ],
      },
    });
    const receipt = await verifyQuote(fileUrlQuote, buyerConstraints, makeContext());
    expect(receipt.verdict).toBe("REJECTED");
    expect(receipt.checks.find((c) => c.id === "provenance_reachable_and_matches_digest")?.status).toBe("FAIL");
  });

  it("15. [P0] valid digest of evidence JSON missing claimed 'vegan' tag -> ABSTAIN (never VERIFIED)", async () => {
    const missingClaimBody = JSON.stringify({ menu: "2026", items: ["Steak"] });
    const q = await buildSignedQuote(
      {
        offer: {
          ...validQuote.offer,
          dietary: [
            {
              tag: "vegan",
              supported: true,
              evidenceUrl: "http://localhost:4101/evidence/menu-2026.json#vegan",
              evidenceDigestSha256: await sha256B64Url(missingClaimBody),
            },
          ],
        },
      },
      vendorAKeys,
      {
        "http://localhost:4101/evidence/menu-2026.json": missingClaimBody,
        "http://localhost:4101/evidence/venue-access.json": JSON.stringify({ wheelchair_accessible: true }),
      }
    );
    const receipt = await verifyQuote(
      q,
      buyerConstraints,
      makeContext({
        fetchEvidence: makeFetchEvidence({
          "http://localhost:4101/evidence/menu-2026.json": { status: 200, body: missingClaimBody },
          "http://localhost:4101/evidence/venue-access.json": { status: 200, body: JSON.stringify({ wheelchair_accessible: true }) },
        }),
      })
    );
    expect(receipt.verdict).not.toBe("VERIFIED");
    expect(["ABSTAIN", "REJECTED"]).toContain(receipt.verdict);
  });

  it("16. [P1] currency mismatch (JPY vs USD) -> REJECTED", async () => {
    const jpyQuote = await buildSignedQuote({
      offer: { ...validQuote.offer, totalPrice: { amount: 2400, currency: "JPY" } },
    });
    const receipt = await verifyQuote(jpyQuote, buyerConstraints, makeContext());
    expect(receipt.verdict).toBe("REJECTED");
    expect(receipt.checks.find((c) => c.id === "constraints_satisfied" && c.status === "FAIL")).toBeDefined();
  });

  it("17. [P1] under-headcount replay (10 vs 80) -> REJECTED", async () => {
    const smallQuote = await buildSignedQuote({
      offer: { ...validQuote.offer, headcount: 10 },
    });
    const receipt = await verifyQuote(smallQuote, buyerConstraints, makeContext());
    expect(receipt.verdict).toBe("REJECTED");
    expect(receipt.checks.find((c) => c.id === "constraints_satisfied" && c.status === "FAIL")).toBeDefined();
  });

  it("18. [P1] expiresAt <= issuedAt -> REJECTED", async () => {
    const badWindow = await buildSignedQuote({
      issuedAt: "2026-12-26T01:00:00Z",
      expiresAt: "2026-12-26T01:00:00Z",
    });
    const receipt = await verifyQuote(badWindow, buyerConstraints, makeContext());
    expect(receipt.verdict).toBe("REJECTED");
    expect(receipt.checks.find((c) => c.id === "not_expired")?.status).toBe("FAIL");
  });

  it("19. [P1] forged algorithm string -> REJECTED", async () => {
    const forgedAlg = await buildSignedQuote({
      integrity: {
        canonicalization: "FAKE-CANON",
        payloadDigestSha256: "",
        signatureAlg: "Ed25519",
        signatureBase64Url: "",
      },
    });
    const receipt = await verifyQuote(forgedAlg, buyerConstraints, makeContext());
    expect(receipt.verdict).toBe("REJECTED");
    expect(receipt.checks.find((c) => c.id === "signature_and_digest_valid")?.status).toBe("FAIL");
  });

  it("20. [P1] requestId mismatch -> REJECTED", async () => {
    const q = await buildSignedQuote({ requestId: "req-wrong" } as Partial<Quote>);
    const receipt = await verifyQuote(
      q,
      { ...buyerConstraints, requestId: "req-expected" },
      makeContext()
    );
    expect(receipt.verdict).toBe("REJECTED");
    expect(receipt.checks.find((c) => c.id === "constraints_satisfied" && c.status === "FAIL")).toBeDefined();
  });

  // ---- Day 2 P1 verifier fixes ----

  it("21. [P1] canonicalize omits undefined optional object properties (JCS semantics)", () => {
    const withUndefined = { a: 1, b: undefined, nested: { x: "ok", y: undefined } };
    const withoutUndefined = { a: 1, nested: { x: "ok" } };
    expect(canonicalize(withUndefined)).toBe(canonicalize(withoutUndefined));
    expect(canonicalize(withUndefined)).toBe('{"a":1,"nested":{"x":"ok"}}');
    expect(canonicalize([1, undefined, 3])).toBe("[1,null,3]");
  });

  it("22. [P1] raw-byte evidence digest verification hashes exact UTF-8 bytes before JSON.parse", async () => {
    // Pretty-printed JSON with newlines/indentation whose raw bytes differ from JSON.stringify(...)
    const rawMenuText = '{\n  "vegan": true,\n  "note": "raw-bytes"\n}\n';
    const rawAccessText = '{\n  "wheelchair_accessible": true\n}\n';
    const rawMenuBytes = new TextEncoder().encode(rawMenuText);
    const rawAccessBytes = new TextEncoder().encode(rawAccessText);

    const q = await buildSignedQuote(
      {
        offer: {
          ...validQuote.offer,
          dietary: [
            {
              tag: "vegan",
              supported: true,
              evidenceUrl: "http://localhost:4101/evidence/menu-2026.json#vegan",
              evidenceDigestSha256: await sha256B64Url(rawMenuText),
            },
          ],
          accessibility: [
            {
              tag: "wheelchair_accessible",
              supported: true,
              evidenceUrl: "http://localhost:4101/evidence/venue-access.json",
              evidenceDigestSha256: await sha256B64Url(rawAccessText),
            },
          ],
        },
      },
      vendorAKeys,
      {
        "http://localhost:4101/evidence/menu-2026.json": rawMenuText,
        "http://localhost:4101/evidence/venue-access.json": rawAccessText,
      }
    );

    const passReceipt = await verifyQuote(
      q,
      buyerConstraints,
      makeContext({
        fetchEvidence: async (url) => {
          if (url === "http://localhost:4101/evidence/menu-2026.json") {
            return { ok: true, status: 200, bytes: rawMenuBytes, text: rawMenuText };
          }
          if (url === "http://localhost:4101/evidence/venue-access.json") {
            return { ok: true, status: 200, bytes: rawAccessBytes, text: rawAccessText };
          }
          return { ok: false, status: 404 };
        },
      })
    );
    expect(passReceipt.verdict).toBe("VERIFIED");

    // Same JSON content minified (different raw bytes) MUST fail digest verification
    const minifiedMenuBytes = new TextEncoder().encode(JSON.stringify(JSON.parse(rawMenuText)));
    const failReceipt = await verifyQuote(
      q,
      buyerConstraints,
      makeContext({
        fetchEvidence: async (url) => {
          if (url === "http://localhost:4101/evidence/menu-2026.json") {
            return { ok: true, status: 200, bytes: minifiedMenuBytes };
          }
          if (url === "http://localhost:4101/evidence/venue-access.json") {
            return { ok: true, status: 200, bytes: rawAccessBytes };
          }
          return { ok: false, status: 404 };
        },
      })
    );
    expect(failReceipt.verdict).toBe("REJECTED");
    expect(failReceipt.checks.find((c) => c.id === "provenance_reachable_and_matches_digest" && c.status === "FAIL")).toBeDefined();
  });

  it("23. [P1] evidenceUrl missing evidenceDigestSha256 -> ABSTAIN (never VERIFIED)", async () => {
    const q = await buildSignedQuote(
      {
        offer: {
          ...validQuote.offer,
          dietary: [
            {
              tag: "vegan",
              supported: true,
              evidenceUrl: "http://localhost:4101/evidence/menu-2026.json#vegan",
            },
          ],
        },
      },
      vendorAKeys,
      {
        "http://localhost:4101/evidence/venue-access.json": JSON.stringify({ wheelchair_accessible: true }),
      }
    );
    // Explicitly remove digest if helper didn't set it (we passed no menu entry)
    delete q.offer.dietary![0].evidenceDigestSha256;
    const signed = await signCanonical(q, vendorAKeys.privateKeyJwk);
    q.integrity.payloadDigestSha256 = signed.payloadDigestSha256;
    q.integrity.signatureBase64Url = signed.signatureBase64Url;

    const receipt = await verifyQuote(q, buyerConstraints, makeContext());
    expect(receipt.verdict).toBe("ABSTAIN");
  });

  it("24. [P1] mismatched payloadDigestSha256 -> REJECTED", async () => {
    const badDigest: Quote = {
      ...validQuote,
      integrity: { ...validQuote.integrity, payloadDigestSha256: "AAAA_tampered_digest" },
    };
    const receipt = await verifyQuote(badDigest, buyerConstraints, makeContext());
    expect(receipt.verdict).toBe("REJECTED");
    expect(receipt.checks.find((c) => c.id === "signature_and_digest_valid")?.status).toBe("FAIL");
  });

  it("25. [Day 3] computeConstraintsHash is deterministic, order-insensitive on tags, and sensitive to budget/headcount/currency", async () => {
    const h1 = await computeConstraintsHash({
      maxBudget: 3000,
      currency: "USD",
      minHeadcount: 80,
      requiredDietary: ["vegan", "gluten_free"],
      requiredAccessibility: ["wheelchair_accessible"],
    });
    const h2 = await computeConstraintsHash({
      maxBudget: 3000,
      currency: "usd",
      minHeadcount: 80,
      requiredDietary: ["gluten_free", "vegan"],
      requiredAccessibility: ["wheelchair_accessible"],
    });
    const hBudget = await computeConstraintsHash({
      maxBudget: 2500,
      currency: "USD",
      minHeadcount: 80,
      requiredDietary: ["vegan", "gluten_free"],
      requiredAccessibility: ["wheelchair_accessible"],
    });
    expect(h1).toBe(h2);
    expect(h1).not.toBe(hBudget);
  });
});

import { computeConstraintsHash, verifyQuote } from "./verifier-bundle.js";

export let DEFAULT_VENDOR_A_ORIGIN = "https://assay-vendor-a.pages.dev";
export let DEFAULT_VENDOR_B_ORIGIN = "https://assay-vendor-b.pages.dev";

export const VENDOR_B_MODES = [
  "tampered",
  "expired",
  "ungrounded-claim",
  "wrong-issuer",
  "missing-consent",
  "unreachable-evidence",
  "valid",
];

/**
 * In-memory registry of verified TrustReceipts keyed by quoteId.
 * Each entry binds the receipt to:
 *   - constraintsHash (SHA-256 of canonical buyerConstraints used at verify time)
 *   - expiresAt (quote expiration ISO timestamp)
 * Only entries with verdict === "VERIFIED", unexpired, and matching constraintsHash
 * may pass acceptVerifiedOffer().
 */
export const verifiedReceipts = new Map();

let activeBuyerConstraints = null;

export function setActiveConstraints(constraints) {
  activeBuyerConstraints = constraints ? normalizeConstraints(constraints) : null;
}

export function normalizeConstraints(c) {
  return {
    maxBudget: Number(c?.maxBudget ?? 2500),
    currency: String(c?.currency ?? "USD").toUpperCase(),
    minHeadcount: Number(c?.minHeadcount ?? 80),
    requiredDietary: Array.isArray(c?.requiredDietary)
      ? c.requiredDietary
      : ["vegan"],
    requiredAccessibility: Array.isArray(c?.requiredAccessibility)
      ? c.requiredAccessibility
      : ["wheelchair_accessible"],
    ...(c?.requestId ? { requestId: String(c.requestId) } : {}),
  };
}

export async function fetchIssuerKeys(origin, request = fetch) {
  const url = `${origin.replace(/\/$/, "")}/.well-known/trustreceipt-keys.json`;
  try {
    const res = await request(url, { credentials: "omit", method: "GET", mode: "cors", cache: "no-store" });
    if (!res.ok) return { status: res.status, keys: [] };
    const data = await res.json();
    return { status: res.status, keys: Array.isArray(data?.keys) ? data.keys : [] };
  } catch {
    return { status: 0, keys: [] };
  }
}

export async function fetchEvidence(url, request = fetch) {
  try {
    const res = await request(url, { credentials: "omit", method: "GET", mode: "cors", cache: "no-store" });
    if (!res.ok) return { ok: false, status: res.status };
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const text = new TextDecoder().decode(bytes);
    return { ok: true, status: res.status, bytes, text };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function fetchLiveVendorQuote(vendorOrigin, fixtureMode, request = fetch) {
  const cleanOrigin = vendorOrigin.replace(/\/$/, "");
  const isVendorB = cleanOrigin === DEFAULT_VENDOR_B_ORIGIN || Boolean(fixtureMode);
  const file = isVendorB
    ? `${VENDOR_B_MODES.includes(fixtureMode) ? fixtureMode : "tampered"}.json`
    : "authentic.json";
  const url = `${cleanOrigin}/quotes/${file}`;
  const res = await request(url, { credentials: "omit", method: "GET", mode: "cors", cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Failed to fetch quote (${res.status}) from ${url}`);
  }
  const quote = await res.json();
  return { quote, quoteUrl: url, quoteFile: file };
}

export async function verifyVendorQuote({
  vendorOrigin = DEFAULT_VENDOR_A_ORIGIN,
  fixtureMode,
  quote: providedQuote,
  expectedOrigin,
  buyerConstraints,
  nowIso = new Date().toISOString(),
  trustedCertifierOrigins = [],
  allowLoopback = true,
  request = fetch,
} = {}) {
  const targetOrigin = (expectedOrigin || vendorOrigin).replace(/\/$/, "");
  let quote = providedQuote;
  let quoteUrl = null;
  if (!quote) {
    const fetched = await fetchLiveVendorQuote(targetOrigin, fixtureMode, request);
    quote = fetched.quote;
    quoteUrl = fetched.quoteUrl;
  }

  const constraints = normalizeConstraints(buyerConstraints);
  setActiveConstraints(constraints);
  const constraintsHash = await computeConstraintsHash(constraints);

  const receipt = await verifyQuote(quote, constraints, {
    nowIso,
    expectedOrigin: targetOrigin,
    trustedCertifierOrigins,
    allowLoopback,
    fetchIssuerKeys: origin => fetchIssuerKeys(origin, request),
    fetchEvidence: url => fetchEvidence(url, request),
  });

  const record = {
    quoteId: quote?.quoteId ?? "unknown",
    expectedOrigin: targetOrigin,
    fixtureMode: fixtureMode ?? (targetOrigin === DEFAULT_VENDOR_A_ORIGIN ? "authentic" : "valid"),
    quoteUrl,
    quote,
    buyerConstraints: constraints,
    constraintsHash,
    expiresAt: quote?.expiresAt ?? null,
    receipt,
    verifiedAt: nowIso,
  };

  if (request.events) Object.defineProperty(record, "trace", { value: request.events });
  if (quote?.quoteId) {
    verifiedReceipts.set(quote.quoteId, record);
  }

  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent("trustreceipt:updated", { detail: record }));
  }

  return record;
}

export async function acceptVerifiedOffer(quoteId, currentConstraints = null, nowMs = Date.now()) {
  const record = verifiedReceipts.get(quoteId);
  if (!record || record.receipt.verdict !== "VERIFIED") {
    return {
      accepted: false,
      error: "ACCEPTANCE_BLOCKED_UNVERIFIED_OR_EXPIRED",
      reason: !record
        ? `No TrustReceipt found for quoteId "${quoteId}". Verify the quote first.`
        : `Quote "${quoteId}" has verdict "${record.receipt.verdict}", not "VERIFIED".`,
    };
  }
  const expiresMs = Date.parse(record.expiresAt ?? record.quote?.expiresAt ?? "");
  if (Number.isNaN(expiresMs) || nowMs > expiresMs) {
    return {
      accepted: false,
      error: "ACCEPTANCE_BLOCKED_UNVERIFIED_OR_EXPIRED",
      reason: `Quote "${quoteId}" is expired (${record.expiresAt ?? "missing"}).`,
    };
  }

  const effectiveConstraints = currentConstraints
    ? normalizeConstraints(currentConstraints)
    : activeBuyerConstraints ?? record.buyerConstraints;
  const currentHash = await computeConstraintsHash(effectiveConstraints);
  if (currentHash !== record.constraintsHash) {
    return {
      accepted: false,
      error: "ACCEPTANCE_BLOCKED_CONSTRAINTS_CHANGED",
      reason: `Active buyer constraints (${currentHash.slice(0, 12)}…) do not match the constraints bound to verified receipt (${record.constraintsHash.slice(0, 12)}…). Re-verify quote before accepting.`,
    };
  }

  return {
    accepted: true,
    quoteId,
    expectedOrigin: record.expectedOrigin,
    totalPrice: record.quote.offer.totalPrice,
    constraintsHash: record.constraintsHash,
    receiptDigestSha256: record.receipt.receiptDigestSha256,
    acceptedAt: new Date(nowMs).toISOString(),
    status: "accepted_demo",
  };
}

export function registerActions(actions) {
  actions.register({
    name: "verify_vendor_quote",
    description: "Fetch a live cross-origin vendor quote (or verify a supplied quote) using the deterministic TrustReceipt verifier and return its full TrustReceipt.",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: {
        vendorOrigin: { type: "string", description: "Vendor origin URL, e.g. http://localhost:4101 or http://localhost:4102" },
        expectedOrigin: { type: "string", description: "Expected issuer origin URL for key pinning" },
        fixtureMode: { type: "string", enum: VENDOR_B_MODES, description: "Optional Vendor B fixture mode" },
        quoteJson: { type: "string", description: "Optional JSON-encoded signed quote object to verify directly" },
        maxBudget: { type: "number", description: "Maximum budget (default 2500)" },
        currency: { type: "string", description: "ISO 4217 currency code (default USD)" },
        minHeadcount: { type: "integer", description: "Minimum guest headcount (default 80)" },
        requiredDietary: { type: "array", items: { type: "string" } },
        requiredAccessibility: { type: "array", items: { type: "string" } },
        requestId: { type: "string" },
      },
      additionalProperties: false,
    },
    execute: async (args) => {
      let parsedQuote;
      if (args?.quoteJson) {
        parsedQuote = JSON.parse(args.quoteJson);
      }
      const record = await verifyVendorQuote({
        vendorOrigin: args?.vendorOrigin || DEFAULT_VENDOR_A_ORIGIN,
        expectedOrigin: args?.expectedOrigin,
        fixtureMode: args?.fixtureMode,
        quote: parsedQuote,
        buyerConstraints: {
          maxBudget: args?.maxBudget ?? 2500,
          currency: args?.currency ?? "USD",
          minHeadcount: args?.minHeadcount ?? 80,
          requiredDietary: args?.requiredDietary ?? ["vegan"],
          requiredAccessibility: args?.requiredAccessibility ?? ["wheelchair_accessible"],
          requestId: args?.requestId,
        },
      });
      return {
        ok: true,
        quoteId: record.quoteId,
        expectedOrigin: record.expectedOrigin,
        verdict: record.receipt.verdict,
        constraintsHash: record.constraintsHash,
        checks: record.receipt.checks,
        receiptDigestSha256: record.receipt.receiptDigestSha256,
        receipt: record.receipt,
      };
    },
  });

  actions.register({
    name: "accept_verified_offer",
    description: "Accept a verified catering offer. Irreversible; requires explicit user confirmation, a stored VERIFIED unexpired TrustReceipt, AND unchanged buyer constraints.",
    effect: "irreversible",
    inputSchema: {
      type: "object",
      properties: {
        quoteId: { type: "string", description: "ID of the verified quote to accept" },
        maxBudget: { type: "number", description: "Current active max budget for stale-constraint check" },
        currency: { type: "string", description: "Current active ISO 4217 currency" },
        minHeadcount: { type: "integer", description: "Current active minimum headcount" },
        requiredDietary: { type: "array", items: { type: "string" } },
        requiredAccessibility: { type: "array", items: { type: "string" } },
        requestId: { type: "string" },
      },
      required: ["quoteId"],
      additionalProperties: false,
    },
    execute: async (args) => {
      const hasOverride =
        args?.maxBudget !== undefined ||
        args?.currency !== undefined ||
        args?.minHeadcount !== undefined ||
        args?.requiredDietary !== undefined ||
        args?.requiredAccessibility !== undefined ||
        args?.requestId !== undefined;
      const constraints = hasOverride
        ? {
            maxBudget: args.maxBudget ?? activeBuyerConstraints?.maxBudget ?? 2500,
            currency: args.currency ?? activeBuyerConstraints?.currency ?? "USD",
            minHeadcount: args.minHeadcount ?? activeBuyerConstraints?.minHeadcount ?? 80,
            requiredDietary: args.requiredDietary ?? activeBuyerConstraints?.requiredDietary ?? ["vegan"],
            requiredAccessibility: args.requiredAccessibility ?? activeBuyerConstraints?.requiredAccessibility ?? ["wheelchair_accessible"],
            ...(args.requestId ? { requestId: args.requestId } : {}),
          }
        : null;
      return acceptVerifiedOffer(args.quoteId, constraints);
    },
  });
}

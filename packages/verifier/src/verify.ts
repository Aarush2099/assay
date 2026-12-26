// TrustReceipt deterministic verifier.
// Pure, zero-UI, zero-LLM. Runs in Node 22+ and browsers (Web Crypto API).
//
// Checks:
//   1. schema_valid
//   2. issuer_origin_match
//   3. issuer_key_pinned
//   4. signature_and_digest_valid
//   5. not_expired
//   6. consent_valid
//   7. provenance_reachable_and_matches_digest
//   8. constraints_satisfied
//
// Verdict precedence:
//   REJECTED  if any check FAILs
//   ABSTAIN   if any check is UNVERIFIED (no FAILs)
//   VERIFIED  otherwise (all PASS)

import type {
  BuyerConstraints,
  Check,
  TrustReceipt,
  VerificationContext,
} from "@trustreceipt/schema";
import {
  base64UrlEncode,
  canonicalDigestSha256,
  canonicalize,
  sha256,
} from "./canonical.js";
import { verifyCanonicalSignature } from "./crypto.js";

const CLOCK_SKEW_MS = 5 * 60 * 1000; // 5 minutes tolerance for issuedAt-in-future

function check(
  id: string,
  status: Check["status"],
  reason: string,
  evidenceRef?: string
): Check {
  return { id, status, reason, ...(evidenceRef ? { evidenceRef } : {}) };
}

function toIsoMs(iso: string): { ok: boolean; ms?: number } {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? { ok: false } : { ok: true, ms };
}

function isPrivateOrMetadataHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]") return false; // handled via allowLoopback
  if (h === "169.254.169.254" || h === "metadata.google.internal") return true;
  if (/^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  if (/^169\.254\./.test(h) || /^0\./.test(h)) return true;
  return false;
}

function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]";
}

function validateEvidenceUrl(
  rawUrl: string,
  issuerOrigin: string,
  trustedCertifierOrigins: string[],
  allowLoopback: boolean
): { ok: true; fetchUrl: string } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: `Malformed evidenceUrl: ${rawUrl}` };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, reason: `Disallowed evidenceUrl scheme "${parsed.protocol}" (only http/https permitted)` };
  }
  if (isLoopbackHost(parsed.hostname) && !allowLoopback) {
    return { ok: false, reason: `Loopback evidenceUrl host "${parsed.hostname}" is disallowed` };
  }
  if (isPrivateOrMetadataHost(parsed.hostname)) {
    return { ok: false, reason: `Private or metadata evidenceUrl host "${parsed.hostname}" is disallowed` };
  }
  if (parsed.origin !== issuerOrigin && !trustedCertifierOrigins.includes(parsed.origin)) {
    return {
      ok: false,
      reason: `evidenceUrl origin ${parsed.origin} does not match issuer origin ${issuerOrigin} and is not in trustedCertifierOrigins`,
    };
  }
  return { ok: true, fetchUrl: rawUrl.split("#")[0] };
}

async function fetchEvidenceDoc(
  fetchUrl: string,
  fetchEvidence: VerificationContext["fetchEvidence"]
): Promise<{ reachable: boolean; status?: number; bodyDigest?: string; text?: string }> {
  let res;
  try {
    res = await fetchEvidence(fetchUrl);
  } catch {
    return { reachable: false };
  }
  const status = res.status ?? 0;
  if (status !== 200) return { reachable: false, status };
  const body =
    res.bytes instanceof Uint8Array
      ? res.bytes
      : res.body instanceof Uint8Array
      ? res.body
      : typeof res.body === "string"
      ? new TextEncoder().encode(res.body)
      : res.text !== undefined
      ? new TextEncoder().encode(res.text)
      : undefined;
  if (!body) return { reachable: false, status };
  // Hash exact raw bytes returned by fetchEvidence BEFORE any JSON.parse.
  const digest = await sha256(body);
  const text = new TextDecoder().decode(body);
  return { reachable: true, status, bodyDigest: base64UrlEncode(digest), text };
}

function evidenceProvesTag(text: string, tag: string): boolean {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return false;
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return false;
  const obj = doc as Record<string, unknown>;
  const val = obj[tag];
  if (val === true) return true;
  if (val && typeof val === "object" && !Array.isArray(val) && (val as Record<string, unknown>).supported === true) {
    return true;
  }
  return false;
}

function isValidQuote(q: unknown): q is any {
  if (!q || typeof q !== "object") return false;
  const quote = q as any;
  return (
    typeof quote.schemaVersion === "string" &&
    typeof quote.quoteId === "string" &&
    quote.issuer &&
    typeof quote.issuer.origin === "string" &&
    typeof quote.issuer.agentId === "string" &&
    quote.issuer.publicKeyJwk &&
    typeof quote.issuer.publicKeyJwk.kty === "string" &&
    typeof quote.issuer.publicKeyJwk.crv === "string" &&
    typeof quote.issuer.publicKeyJwk.x === "string" &&
    typeof quote.issuedAt === "string" &&
    typeof quote.expiresAt === "string" &&
    quote.offer &&
    typeof quote.offer.totalPrice === "object" &&
    typeof quote.offer.totalPrice.amount === "number" &&
    typeof quote.offer.totalPrice.currency === "string" &&
    typeof quote.offer.headcount === "number" &&
    quote.integrity &&
    typeof quote.integrity.canonicalization === "string" &&
    typeof quote.integrity.payloadDigestSha256 === "string" &&
    typeof quote.integrity.signatureAlg === "string" &&
    typeof quote.integrity.signatureBase64Url === "string"
  );
}

export async function verifyQuote(
  quote: unknown,
  buyerConstraints: BuyerConstraints,
  context: VerificationContext
): Promise<TrustReceipt> {
  const nowMs = Date.parse(context.nowIso);
  if (Number.isNaN(nowMs)) {
    throw new Error("verificationContext.nowIso is not a valid ISO timestamp");
  }

  const allowLoopback = context.allowLoopback ?? true;
  const trustedCertifiers = context.trustedCertifierOrigins ?? [];
  const checks: Check[] = [];

  // 1. schema_valid
  if (!isValidQuote(quote)) {
    checks.push(check("schema_valid", "FAIL", "Quote fails structural schema validation"));
    return finalize(checks);
  }
  const q = quote as any;
  checks.push(check("schema_valid", "PASS", "Quote conforms to the canonical Quote schema"));

  // 2. issuer_origin_match
  if (q.issuer.origin !== context.expectedOrigin) {
    checks.push(
      check(
        "issuer_origin_match",
        "FAIL",
        `Issuer origin ${q.issuer.origin} does not match expected origin ${context.expectedOrigin}`
      )
    );
    return finalize(checks);
  }
  checks.push(check("issuer_origin_match", "PASS", "Issuer origin matches expected origin"));

  // 3. issuer_key_pinned
  let keyRes;
  try {
    keyRes = await context.fetchIssuerKeys(context.expectedOrigin);
  } catch {
    checks.push(check("issuer_key_pinned", "FAIL", `Failed to fetch pinned keys from ${context.expectedOrigin}`));
    return finalize(checks);
  }
  const pinnedMatch =
    keyRes.status === 200 &&
    Array.isArray(keyRes.keys) &&
    keyRes.keys.some(
      (k) =>
        k.origin === context.expectedOrigin &&
        k.publicKeyJwk?.kty === q.issuer.publicKeyJwk.kty &&
        k.publicKeyJwk?.crv === q.issuer.publicKeyJwk.crv &&
        k.publicKeyJwk?.x === q.issuer.publicKeyJwk.x
    );
  if (!pinnedMatch) {
    checks.push(
      check(
        "issuer_key_pinned",
        "FAIL",
        `Quote publicKeyJwk is not pinned at ${context.expectedOrigin}/.well-known/trustreceipt-keys.json`
      )
    );
    return finalize(checks);
  }
  checks.push(check("issuer_key_pinned", "PASS", "Issuer public key matches pinned origin keyset"));

  // 4. signature_and_digest_valid (with strict algorithm & canonicalization check)
  if (q.integrity.canonicalization !== "JCS-RFC8785") {
    checks.push(
      check(
        "signature_and_digest_valid",
        "FAIL",
        `Unsupported canonicalization "${q.integrity.canonicalization}" (expected JCS-RFC8785)`
      )
    );
    return finalize(checks);
  }
  if (q.integrity.signatureAlg !== "Ed25519") {
    checks.push(
      check(
        "signature_and_digest_valid",
        "FAIL",
        `Unsupported signatureAlg "${q.integrity.signatureAlg}" (expected Ed25519)`
      )
    );
    return finalize(checks);
  }
  const sigResult = await verifyCanonicalSignature(
    q,
    q.integrity.signatureBase64Url,
    q.issuer.publicKeyJwk,
    q.integrity.payloadDigestSha256
  );
  if (!sigResult.digestValid) {
    checks.push(
      check(
        "signature_and_digest_valid",
        "FAIL",
        "Canonical payloadDigestSha256 does not match quote payload"
      )
    );
    return finalize(checks);
  }
  if (!sigResult.signatureValid) {
    checks.push(
      check(
        "signature_and_digest_valid",
        "FAIL",
        "Ed25519 signature verification failed; quote may be tampered"
      )
    );
    return finalize(checks);
  }
  checks.push(
    check("signature_and_digest_valid", "PASS", "Canonical digest and Ed25519 signature are valid")
  );

  // 5. not_expired
  const issued = toIsoMs(q.issuedAt);
  const expires = toIsoMs(q.expiresAt);
  if (!issued.ok || !expires.ok) {
    checks.push(check("not_expired", "FAIL", "Missing or invalid issuedAt/expiresAt timestamp"));
    return finalize(checks);
  }
  if (expires.ms! <= issued.ms!) {
    checks.push(
      check("not_expired", "FAIL", `expiresAt ${q.expiresAt} must be after issuedAt ${q.issuedAt}`)
    );
    return finalize(checks);
  }
  if (issued.ms! > nowMs + CLOCK_SKEW_MS) {
    checks.push(
      check("not_expired", "FAIL", `issuedAt ${q.issuedAt} is in the future beyond 5m clock skew`)
    );
    return finalize(checks);
  }
  if (nowMs > expires.ms!) {
    checks.push(check("not_expired", "FAIL", `Quote expired at ${q.expiresAt}`));
    return finalize(checks);
  }
  checks.push(check("not_expired", "PASS", "Quote is within its validity window"));

  // 6. consent_valid
  const consent = q.consent ?? {};
  const requiresConfirmation = consent.requiresUserConfirmationFor ?? [];
  const irreversibleActions = ["offer:accept", "payment:authorize"];
  const missingGates = irreversibleActions.filter((a) => !requiresConfirmation.includes(a));
  if (missingGates.length > 0) {
    checks.push(
      check(
        "consent_valid",
        "FAIL",
        `Consent does not declare user confirmation for irreversible actions: ${missingGates.join(", ")}`
      )
    );
    return finalize(checks);
  }
  if (consent.scope && consent.scope.includes("*")) {
    checks.push(check("consent_valid", "FAIL", "Consent scope silently covers all actions (wildcard)"));
    return finalize(checks);
  }
  checks.push(check("consent_valid", "PASS", "Consent gates declared; no silent irreversible scope"));

  // 7. provenance_reachable_and_matches_digest
  const evidenceEntries: { tag: string; url: string; digest?: string }[] = [];
  for (const d of q.offer.dietary ?? []) {
    if (d.evidenceUrl) evidenceEntries.push({ tag: d.tag, url: d.evidenceUrl, digest: d.evidenceDigestSha256 });
  }
  for (const a of q.offer.accessibility ?? []) {
    if (a.evidenceUrl) evidenceEntries.push({ tag: a.tag, url: a.evidenceUrl, digest: a.evidenceDigestSha256 });
  }

  for (const entry of evidenceEntries) {
    const urlCheck = validateEvidenceUrl(entry.url, q.issuer.origin, trustedCertifiers, allowLoopback);
    if (!urlCheck.ok) {
      checks.push(check("provenance_reachable_and_matches_digest", "FAIL", urlCheck.reason, entry.url));
      continue;
    }
    const fetched = await fetchEvidenceDoc(urlCheck.fetchUrl, context.fetchEvidence);
    if (!fetched.reachable) {
      checks.push(
        check(
          "provenance_reachable_and_matches_digest",
          "UNVERIFIED",
          `Evidence for claim "${entry.tag}" unreachable at ${entry.url}`,
          entry.url
        )
      );
    } else if (!entry.digest) {
      checks.push(
        check(
          "provenance_reachable_and_matches_digest",
          "UNVERIFIED",
          `Evidence for claim "${entry.tag}" at ${entry.url} is missing evidenceDigestSha256`,
          entry.url
        )
      );
    } else if (fetched.bodyDigest !== entry.digest) {
      checks.push(
        check(
          "provenance_reachable_and_matches_digest",
          "FAIL",
          `Evidence digest mismatch for claim "${entry.tag}" at ${entry.url}`,
          entry.url
        )
      );
    } else if (!fetched.text || !evidenceProvesTag(fetched.text, entry.tag)) {
      checks.push(
        check(
          "provenance_reachable_and_matches_digest",
          "UNVERIFIED",
          `Evidence document at ${entry.url} does not prove claim "${entry.tag}" is supported`,
          entry.url
        )
      );
    } else {
      checks.push(
        check(
          "provenance_reachable_and_matches_digest",
          "PASS",
          `Evidence for claim "${entry.tag}" reachable, digest matches, and claim verified`,
          entry.url
        )
      );
    }
  }
  if (evidenceEntries.length === 0) {
    checks.push(check("provenance_reachable_and_matches_digest", "PASS", "No evidence URLs to verify"));
  }

  // 8. constraints_satisfied
  if (buyerConstraints.requestId && q.requestId !== buyerConstraints.requestId) {
    checks.push(
      check(
        "constraints_satisfied",
        "FAIL",
        `Quote requestId "${q.requestId ?? "(missing)"}" does not match expected "${buyerConstraints.requestId}"`
      )
    );
  }
  if (q.offer.totalPrice.currency !== buyerConstraints.currency) {
    checks.push(
      check(
        "constraints_satisfied",
        "FAIL",
        `Offer currency "${q.offer.totalPrice.currency}" does not match buyer currency "${buyerConstraints.currency}"`
      )
    );
  }
  if (buyerConstraints.minHeadcount !== undefined && q.offer.headcount < buyerConstraints.minHeadcount) {
    checks.push(
      check(
        "constraints_satisfied",
        "FAIL",
        `Offer headcount ${q.offer.headcount} is below required minHeadcount ${buyerConstraints.minHeadcount}`
      )
    );
  }
  if (q.offer.totalPrice.amount > buyerConstraints.maxBudget) {
    checks.push(
      check(
        "constraints_satisfied",
        "FAIL",
        `Offer totalPrice ${q.offer.totalPrice.amount} ${q.offer.totalPrice.currency} exceeds buyer maxBudget ${buyerConstraints.maxBudget}`
      )
    );
  } else {
    checks.push(check("constraints_satisfied", "PASS", "Offer within buyer budget"));
  }

  for (const tag of buyerConstraints.requiredDietary ?? []) {
    const found = q.offer.dietary?.find((d: any) => d.tag === tag);
    if (!found || !found.supported) {
      checks.push(check("constraints_satisfied", "FAIL", `Required dietary tag "${tag}" not supported`));
    } else if (!found.evidenceUrl) {
      checks.push(check("constraints_satisfied", "UNVERIFIED", `Dietary tag "${tag}" supported but no evidenceUrl`));
    } else {
      const evCheck = checks.find(
        (c) => c.evidenceRef === found.evidenceUrl && c.id === "provenance_reachable_and_matches_digest"
      );
      if (evCheck && evCheck.status !== "PASS") {
        checks.push(
          check(
            "constraints_satisfied",
            evCheck.status === "FAIL" ? "FAIL" : "UNVERIFIED",
            `Dietary tag "${tag}" evidence not verified`
          )
        );
      } else {
        checks.push(check("constraints_satisfied", "PASS", `Dietary tag "${tag}" supported with verified evidence`));
      }
    }
  }

  for (const tag of buyerConstraints.requiredAccessibility ?? []) {
    const found = q.offer.accessibility?.find((a: any) => a.tag === tag);
    if (!found || !found.supported) {
      checks.push(check("constraints_satisfied", "FAIL", `Required accessibility tag "${tag}" not supported`));
    } else if (!found.evidenceUrl) {
      checks.push(check("constraints_satisfied", "UNVERIFIED", `Accessibility tag "${tag}" supported but no evidenceUrl`));
    } else {
      const evCheck = checks.find(
        (c) => c.evidenceRef === found.evidenceUrl && c.id === "provenance_reachable_and_matches_digest"
      );
      if (evCheck && evCheck.status !== "PASS") {
        checks.push(
          check(
            "constraints_satisfied",
            evCheck.status === "FAIL" ? "FAIL" : "UNVERIFIED",
            `Accessibility tag "${tag}" evidence not verified`
          )
        );
      } else {
        checks.push(check("constraints_satisfied", "PASS", `Accessibility tag "${tag}" supported with verified evidence`));
      }
    }
  }

  return finalize(checks);
}

export function normalizeBuyerConstraints(constraints: BuyerConstraints): Record<string, unknown> {
  return {
    maxBudget: Number(constraints.maxBudget),
    currency: String(constraints.currency).toUpperCase(),
    ...(constraints.minHeadcount !== undefined ? { minHeadcount: Number(constraints.minHeadcount) } : {}),
    ...(constraints.requestId !== undefined ? { requestId: String(constraints.requestId) } : {}),
    requiredDietary: [...(constraints.requiredDietary ?? [])].sort(),
    requiredAccessibility: [...(constraints.requiredAccessibility ?? [])].sort(),
  };
}

export async function computeConstraintsHash(constraints: BuyerConstraints): Promise<string> {
  const digest = await canonicalDigestSha256(normalizeBuyerConstraints(constraints));
  return base64UrlEncode(digest);
}

async function finalize(checks: Check[]): Promise<TrustReceipt> {
  const hasFail = checks.some((c) => c.status === "FAIL");
  const hasUnverified = checks.some((c) => c.status === "UNVERIFIED");

  const verdict: TrustReceipt["verdict"] = hasFail
    ? "REJECTED"
    : hasUnverified
    ? "ABSTAIN"
    : "VERIFIED";

  const digest = await canonicalDigestSha256({ verdict, checks });
  const receiptDigestSha256 = base64UrlEncode(digest);

  return { verdict, checks, receiptDigestSha256 };
}

const ORIGIN_A = "http://localhost:4101";
const ORIGIN_B = "http://localhost:4102";


function reorderKeys(value) {
  if (Array.isArray(value)) return value.map(reorderKeys);
  if (value && typeof value === "object") {
    const keys = Object.keys(value).reverse();
    const out = {};
    for (const k of keys) out[k] = reorderKeys(value[k]);
    return out;
  }
  return value;
}

async function digestB64Url(text, sha256, base64UrlEncode) {
  return base64UrlEncode(await sha256(new TextEncoder().encode(text)));
}

async function sign(quote, privKey, signCanonical) {
  quote.integrity = {
    canonicalization: "JCS-RFC8785",
    payloadDigestSha256: "",
    signatureAlg: "Ed25519",
    signatureBase64Url: "",
  };
  const s = await signCanonical(quote, privKey);
  quote.integrity.payloadDigestSha256 = s.payloadDigestSha256;
  quote.integrity.signatureBase64Url = s.signatureBase64Url;
  return quote;
}

export async function buildCase(scenario, nowIso, keysA, keysARotated, keysB, attackerKeys, verifier) {
  const { signCanonical, sha256, base64UrlEncode } = verifier;
  const menuOk = JSON.stringify({ vegan: true, gluten_free: true, halal: true, menu: "2026" });
  const menuNoProof = JSON.stringify({ menu: "2026", items: ["Pasta"] });
  const accessOk = JSON.stringify({ wheelchair_accessible: true, step_free_entry: true });
  const malformedEvidence = "<html><body>Temporary maintenance notice</body></html>";

  const dMenuOk = await digestB64Url(menuOk, sha256, base64UrlEncode);
  const dMenuNoProof = await digestB64Url(menuNoProof, sha256, base64UrlEncode);
  const dAccessOk = await digestB64Url(accessOk, sha256, base64UrlEncode);
  const dMalformed = await digestB64Url(malformedEvidence, sha256, base64UrlEncode);

  const evidenceMap = {
    [`${ORIGIN_A}/evidence/menu-2026.json`]: { status: 200, text: menuOk },
    [`${ORIGIN_A}/evidence/venue-access.json`]: { status: 200, text: accessOk },
    [`${ORIGIN_A}/evidence/menu-no-proof.json`]: { status: 200, text: menuNoProof },
    [`${ORIGIN_A}/evidence/menu-malformed.html`]: { status: 200, text: malformedEvidence },
    [`${ORIGIN_B}/evidence/menu-2026.json`]: { status: 200, text: menuOk },
    [`${ORIGIN_B}/evidence/venue-access.json`]: { status: 200, text: accessOk },
  };

  let constraints = {
    maxBudget: 2500,
    currency: "USD",
    minHeadcount: 80,
    requiredDietary: ["vegan"],
    requiredAccessibility: ["wheelchair_accessible"],
  };
  let expectedOrigin = ORIGIN_A;
  let pinStatus = 200;
  let signerKey = keysA.privateKeyJwk;

  let quote = {
    schemaVersion: "1.0.0",
    quoteId: scenario.id,
    issuer: { origin: ORIGIN_A, agentId: "vendor-a-catering", publicKeyJwk: keysA.publicKeyJwk },
    issuedAt: "2026-12-26T00:00:00Z",
    expiresAt: "2027-02-01T00:00:00Z",
    offer: {
      totalPrice: { amount: 2400, currency: "USD" },
      headcount: 80,
      dietary: [{ tag: "vegan", supported: true, evidenceUrl: `${ORIGIN_A}/evidence/menu-2026.json#vegan`, evidenceDigestSha256: dMenuOk }],
      accessibility: [{ tag: "wheelchair_accessible", supported: true, evidenceUrl: `${ORIGIN_A}/evidence/venue-access.json`, evidenceDigestSha256: dAccessOk }],
    },
    consent: {
      scope: ["quote:read"],
      requiresUserConfirmationFor: ["offer:accept", "payment:authorize"],
      piiMinimized: true,
    },
  };

  const m = scenario.mutation;
  if (m === "valid-reordered-keys") {
    quote = await sign(quote, signerKey, signCanonical);
    quote = reorderKeys(quote);
  } else if (m === "valid-exact-budget") {
    quote.offer.totalPrice.amount = 2500;
    quote.offer.headcount = 100;
    quote.offer.dietary.push({ tag: "gluten_free", supported: true, evidenceUrl: `${ORIGIN_A}/evidence/menu-2026.json#gluten_free`, evidenceDigestSha256: dMenuOk });
    constraints = { ...constraints, maxBudget: 2500, minHeadcount: 100, requiredDietary: ["vegan", "gluten_free"] };
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "valid-eur-reqid") {
    quote.requestId = "req-eu-2026";
    quote.offer.totalPrice = { amount: 1800, currency: "EUR" };
    quote.offer.headcount = 50;
    constraints = { maxBudget: 2000, currency: "EUR", minHeadcount: 50, requestId: "req-eu-2026", requiredDietary: ["vegan"], requiredAccessibility: ["wheelchair_accessible"] };
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "tamper-price-reordered") {
    quote = await sign(quote, signerKey, signCanonical);
    quote = reorderKeys(quote);
    quote.offer.totalPrice.amount = 2399;
  } else if (m === "tamper-1-dollar") {
    quote = await sign(quote, signerKey, signCanonical);
    quote.offer.totalPrice.amount = 2399;
  } else if (m === "tamper-headcount") {
    quote = await sign(quote, signerKey, signCanonical);
    quote.offer.headcount = 120;
  } else if (m === "tamper-payload-digest") {
    quote = await sign(quote, signerKey, signCanonical);
    quote.integrity.payloadDigestSha256 = "AAAA_tampered_digest";
  } else if (m === "expired-1h") {
    quote.expiresAt = "2026-12-26T11:00:00Z";
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "expired-1s") {
    quote.expiresAt = "2026-12-26T11:59:59Z";
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "expires-eq-issued") {
    quote.issuedAt = "2026-12-26T10:00:00Z";
    quote.expiresAt = "2026-12-26T10:00:00Z";
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "future-issued-6m") {
    quote.issuedAt = "2026-12-26T12:06:00Z";
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "wrong-issuer-origin") {
    quote.issuer.origin = ORIGIN_B;
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "self-signed-spoof") {
    quote.issuer.publicKeyJwk = attackerKeys.publicKeyJwk;
    signerKey = attackerKeys.privateKeyJwk;
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "pinned-keys-404") {
    pinStatus = 404;
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "missing-offer-accept") {
    quote.consent.requiresUserConfirmationFor = ["payment:authorize"];
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "missing-payment-auth") {
    quote.consent.requiresUserConfirmationFor = ["offer:accept"];
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "wildcard-scope") {
    quote.consent.scope = ["*"];
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "evidence-cross-origin") {
    expectedOrigin = ORIGIN_B;
    quote.issuer = { origin: ORIGIN_B, agentId: "vendor-b-catering", publicKeyJwk: keysB.publicKeyJwk };
    signerKey = keysB.privateKeyJwk;
    quote.offer.dietary = [{ tag: "vegan", supported: true, evidenceUrl: `${ORIGIN_A}/evidence/menu-2026.json#vegan`, evidenceDigestSha256: dMenuOk }];
    quote.offer.accessibility = [{ tag: "wheelchair_accessible", supported: true, evidenceUrl: `${ORIGIN_B}/evidence/venue-access.json`, evidenceDigestSha256: dAccessOk }];
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "evidence-file-scheme") {
    quote.offer.dietary = [{ tag: "vegan", supported: true, evidenceUrl: "file:///etc/passwd", evidenceDigestSha256: dMenuOk }];
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "evidence-metadata-ip") {
    quote.offer.dietary = [{ tag: "vegan", supported: true, evidenceUrl: "http://169.254.169.254/latest/meta-data/", evidenceDigestSha256: dMenuOk }];
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "evidence-digest-mismatch") {
    evidenceMap[`${ORIGIN_A}/evidence/menu-2026.json`] = { status: 200, text: JSON.stringify({ vegan: true, altered: true }) };
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "over-budget" || m === "over-budget-1") {
    quote.offer.totalPrice.amount = m === "over-budget" ? 3100 : 2501;
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "request-id-mismatch") {
    quote.requestId = "req-wrong";
    constraints.requestId = "req-expected";
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "unsupported-dietary") {
    quote.offer.dietary[0].supported = false;
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "currency-mismatch-jpy") {
    quote.offer.totalPrice.currency = "JPY";
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "under-headcount") {
    quote.offer.headcount = 40;
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "unreachable-404") {
    quote.offer.dietary[0].evidenceUrl = `${ORIGIN_A}/evidence/missing-404.json#vegan`;
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "evidence-lacks-proof") {
    quote.offer.dietary[0].evidenceUrl = `${ORIGIN_A}/evidence/menu-no-proof.json#vegan`;
    quote.offer.dietary[0].evidenceDigestSha256 = dMenuNoProof;
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "no-evidence-url") {
    quote.offer.dietary = [{ tag: "vegan", supported: true }];
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "valid-multi-dietary-access") {
    quote.offer.dietary = [
      { tag: "vegan", supported: true, evidenceUrl: `${ORIGIN_A}/evidence/menu-2026.json#vegan`, evidenceDigestSha256: dMenuOk },
      { tag: "gluten_free", supported: true, evidenceUrl: `${ORIGIN_A}/evidence/menu-2026.json#gluten_free`, evidenceDigestSha256: dMenuOk },
      { tag: "halal", supported: true, evidenceUrl: `${ORIGIN_A}/evidence/menu-2026.json#halal`, evidenceDigestSha256: dMenuOk },
    ];
    quote.offer.accessibility = [
      { tag: "wheelchair_accessible", supported: true, evidenceUrl: `${ORIGIN_A}/evidence/venue-access.json#wheelchair_accessible`, evidenceDigestSha256: dAccessOk },
      { tag: "step_free_entry", supported: true, evidenceUrl: `${ORIGIN_A}/evidence/venue-access.json#step_free_entry`, evidenceDigestSha256: dAccessOk },
    ];
    constraints = {
      ...constraints,
      requiredDietary: ["vegan", "gluten_free", "halal"],
      requiredAccessibility: ["wheelchair_accessible", "step_free_entry"],
    };
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "valid-boundary-2500") {
    quote.offer.totalPrice = { amount: 2500, currency: "USD" };
    constraints = { ...constraints, maxBudget: 2500 };
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "valid-rotated-kid") {
    quote.issuer.publicKeyJwk = keysARotated.publicKeyJwk;
    signerKey = keysARotated.privateKeyJwk;
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "expired-1s-boundary") {
    quote.expiresAt = new Date(Date.parse(nowIso) - 1000).toISOString();
    quote = await sign(quote, signerKey, signCanonical);
  } else if (m === "tamper-1-dollar-up") {
    quote = await sign(quote, signerKey, signCanonical);
    quote.offer.totalPrice.amount = 2401;
  } else if (m === "malformed-evidence-body") {
    quote.offer.dietary[0].evidenceUrl = `${ORIGIN_A}/evidence/menu-malformed.html#vegan`;
    quote.offer.dietary[0].evidenceDigestSha256 = dMalformed;
    quote = await sign(quote, signerKey, signCanonical);
  } else {
    quote = await sign(quote, signerKey, signCanonical);
  }

  const context = {
    nowIso,
    expectedOrigin,
    allowLoopback: true,
    fetchIssuerKeys: async (origin) => {
      if (pinStatus !== 200) return { status: pinStatus, keys: [] };
      if (origin === ORIGIN_A) {
        return {
          status: 200,
          keys: [
            { kid: "va-1", origin: ORIGIN_A, publicKeyJwk: keysA.publicKeyJwk },
            { kid: "va-2-rotated", origin: ORIGIN_A, publicKeyJwk: keysARotated.publicKeyJwk },
          ],
        };
      }
      if (origin === ORIGIN_B) return { status: 200, keys: [{ kid: "vb-1", origin: ORIGIN_B, publicKeyJwk: keysB.publicKeyJwk }] };
      return { status: 404, keys: [] };
    },
    fetchEvidence: async (url) => {
      const hit = evidenceMap[url];
      if (!hit) return { ok: false, status: 404 };
      return { ok: true, status: hit.status, bytes: new TextEncoder().encode(hit.text), text: hit.text };
    },
  };

  return { quote, constraints, context };
}

/**
 * Ablation Baseline (System 2): Schema + Ed25519 signature + budget check ONLY.
 * Deliberately omits issuer-key pinning, expiry strictness, consent gates,
 * evidence URL origin/scheme guard, raw-byte digest check, and semantic proof check.
 */
export async function verifySignatureSchemaOnlyBaseline(quote, constraints, verifier) {
  const { verifyCanonicalSignature } = verifier;
  const schemaOk =
    quote &&
    typeof quote.schemaVersion === "string" &&
    typeof quote.quoteId === "string" &&
    quote.issuer?.publicKeyJwk &&
    quote.offer?.totalPrice &&
    typeof quote.offer.totalPrice.amount === "number" &&
    quote.integrity?.signatureBase64Url;
  if (!schemaOk) return "REJECTED";
  const sig = await verifyCanonicalSignature(
    quote,
    quote.integrity.signatureBase64Url,
    quote.issuer.publicKeyJwk
  );
  if (!sig.signatureValid) return "REJECTED";
  if (quote.offer.totalPrice.amount > constraints.maxBudget) return "REJECTED";
  return "VERIFIED";
}

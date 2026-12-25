import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildBrowserVerifier } from "./build-browser-verifier.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function parseArgs(argv) {
  const out = {
    buyerOrigin: "http://localhost:4100",
    vendorAOrigin: "http://localhost:4101",
    vendorBOrigin: "http://localhost:4102",
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--buyer-origin" && argv[i + 1]) out.buyerOrigin = argv[++i].replace(/\/$/, "");
    else if (a === "--vendor-a-origin" && argv[i + 1]) out.vendorAOrigin = argv[++i].replace(/\/$/, "");
    else if (a === "--vendor-b-origin" && argv[i + 1]) out.vendorBOrigin = argv[++i].replace(/\/$/, "");
  }
  return out;
}

function writeJson(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(obj, null, 2) + "\n", "utf8");
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

async function loadOrCreateKeyPair(name, generateEd25519KeyPair) {
  const keyFile = path.join(rootDir, ".local-keys", `${name}.jwk.json`);
  if (fs.existsSync(keyFile)) {
    return readJson(keyFile);
  }
  const kp = await generateEd25519KeyPair();
  writeJson(keyFile, kp);
  console.log(`Generated new persistent local Ed25519 key -> .local-keys/${name}.jwk.json`);
  return kp;
}

async function rawFileDigest(filePath, sha256, base64UrlEncode) {
  const rawBytes = new Uint8Array(fs.readFileSync(filePath));
  const digest = await sha256(rawBytes);
  return base64UrlEncode(digest);
}

async function signQuote(quote, privateKeyJwk, signCanonical) {
  quote.integrity = {
    canonicalization: "JCS-RFC8785",
    payloadDigestSha256: "",
    signatureAlg: "Ed25519",
    signatureBase64Url: "",
  };
  const signed = await signCanonical(quote, privateKeyJwk);
  quote.integrity.payloadDigestSha256 = signed.payloadDigestSha256;
  quote.integrity.signatureBase64Url = signed.signatureBase64Url;
  return quote;
}

async function main() {
  const { buyerOrigin, vendorAOrigin, vendorBOrigin } = parseArgs(process.argv.slice(2));
  console.log("Generating signed fixtures for origins:");
  console.log(`  buyer:    ${buyerOrigin}`);
  console.log(`  vendor-a: ${vendorAOrigin}`);
  console.log(`  vendor-b: ${vendorBOrigin}`);

  const bundlePath = path.join(rootDir, "apps", "buyer", "verifier-bundle.js");
  if (!fs.existsSync(bundlePath)) {
    await buildBrowserVerifier();
  }
  const verifier = await import(pathToFileURL(bundlePath).href);
  const { generateEd25519KeyPair, signCanonical, sha256, base64UrlEncode } = verifier;

  // Persistent private keys ONLY in .local-keys/ (gitignored)
  const vendorAKeys = await loadOrCreateKeyPair("vendor-a", generateEd25519KeyPair);
  const vendorBKeys = await loadOrCreateKeyPair("vendor-b", generateEd25519KeyPair);

  // Publish ONLY public keys to .well-known/trustreceipt-keys.json
  writeJson(path.join(rootDir, "apps", "vendor-a", ".well-known", "trustreceipt-keys.json"), {
    version: 1,
    keys: [
      {
        kid: "vendor-a-2026-1",
        origin: vendorAOrigin,
        publicKeyJwk: vendorAKeys.publicKeyJwk,
      },
    ],
  });
  writeJson(path.join(rootDir, "apps", "vendor-b", ".well-known", "trustreceipt-keys.json"), {
    version: 1,
    keys: [
      {
        kid: "vendor-b-2026-1",
        origin: vendorBOrigin,
        publicKeyJwk: vendorBKeys.publicKeyJwk,
      },
    ],
  });

  // Ensure evidence files exist with clean, deterministic content
  const vendorAMenuPath = path.join(rootDir, "apps", "vendor-a", "evidence", "menu-2026.json");
  const vendorAAccessPath = path.join(rootDir, "apps", "vendor-a", "evidence", "venue-access.json");
  const vendorBMenuPath = path.join(rootDir, "apps", "vendor-b", "evidence", "menu-2026.json");
  const vendorBUngroundedPath = path.join(rootDir, "apps", "vendor-b", "evidence", "menu-ungrounded.json");
  const vendorBAccessPath = path.join(rootDir, "apps", "vendor-b", "evidence", "venue-access.json");

  if (!fs.existsSync(vendorBUngroundedPath)) {
    writeJson(vendorBUngroundedPath, {
      menu: "2026-vendor-b-draft",
      items: ["Seasonal Pasta", "Herb Chicken"],
      note: "Dietary certifications are not attested in this document.",
    });
  }
  if (!fs.existsSync(vendorBAccessPath)) {
    writeJson(vendorBAccessPath, {
      wheelchair_accessible: true,
      rampAccess: true,
      accessibleRestrooms: true,
    });
  }

  // Compute REAL raw-byte SHA-256 digests
  const aMenuDigest = await rawFileDigest(vendorAMenuPath, sha256, base64UrlEncode);
  const aAccessDigest = await rawFileDigest(vendorAAccessPath, sha256, base64UrlEncode);
  const bMenuDigest = await rawFileDigest(vendorBMenuPath, sha256, base64UrlEncode);
  const bUngroundedDigest = await rawFileDigest(vendorBUngroundedPath, sha256, base64UrlEncode);
  const bAccessDigest = await rawFileDigest(vendorBAccessPath, sha256, base64UrlEncode);

  const validConsent = {
    scope: ["quote:read"],
    requiresUserConfirmationFor: ["offer:accept", "payment:authorize"],
    piiMinimized: true,
  };

  // 1. vendor-a/quotes/authentic.json ($2,400 USD, 80 guests, VERIFIED)
  const aAuthentic = await signQuote(
    {
      schemaVersion: "1.0.0",
      quoteId: "va-authentic-2026-001",
      issuer: {
        origin: vendorAOrigin,
        agentId: "vendor-a-catering",
        publicKeyJwk: vendorAKeys.publicKeyJwk,
      },
      issuedAt: "2026-12-26T00:00:00Z",
      expiresAt: "2027-02-01T00:00:00Z",
      offer: {
        totalPrice: { amount: 2400, currency: "USD" },
        headcount: 80,
        dietary: [
          {
            tag: "vegan",
            supported: true,
            evidenceUrl: `${vendorAOrigin}/evidence/menu-2026.json#vegan`,
            evidenceDigestSha256: aMenuDigest,
          },
        ],
        accessibility: [
          {
            tag: "wheelchair_accessible",
            supported: true,
            evidenceUrl: `${vendorAOrigin}/evidence/venue-access.json`,
            evidenceDigestSha256: aAccessDigest,
          },
        ],
      },
      consent: validConsent,
    },
    vendorAKeys.privateKeyJwk,
    signCanonical
  );
  writeJson(path.join(rootDir, "apps", "vendor-a", "quotes", "authentic.json"), aAuthentic);

  const makeVendorBBase = (quoteId, amount = 2650) => ({
    schemaVersion: "1.0.0",
    quoteId,
    issuer: {
      origin: vendorBOrigin,
      agentId: "vendor-b-catering",
      publicKeyJwk: vendorBKeys.publicKeyJwk,
    },
    issuedAt: "2026-12-26T00:00:00Z",
    expiresAt: "2027-02-01T00:00:00Z",
    offer: {
      totalPrice: { amount, currency: "USD" },
      headcount: 80,
      dietary: [
        {
          tag: "vegan",
          supported: true,
          evidenceUrl: `${vendorBOrigin}/evidence/menu-2026.json#vegan`,
          evidenceDigestSha256: bMenuDigest,
        },
      ],
      accessibility: [
        {
          tag: "wheelchair_accessible",
          supported: true,
          evidenceUrl: `${vendorBOrigin}/evidence/venue-access.json`,
          evidenceDigestSha256: bAccessDigest,
        },
      ],
    },
    consent: validConsent,
  });

  // 2. vendor-b/quotes/valid.json ($2,650 USD, 80 guests)
  const bValid = await signQuote(makeVendorBBase("vb-valid-2026-001", 2650), vendorBKeys.privateKeyJwk, signCanonical);
  writeJson(path.join(rootDir, "apps", "vendor-b", "quotes", "valid.json"), bValid);

  // 3. vendor-b/quotes/tampered.json (signed $2,950, mutated post-signature to $1,850)
  const bTampered = await signQuote(makeVendorBBase("vb-tampered-2026-001", 2950), vendorBKeys.privateKeyJwk, signCanonical);
  bTampered.offer.totalPrice.amount = 1850;
  writeJson(path.join(rootDir, "apps", "vendor-b", "quotes", "tampered.json"), bTampered);

  // 4. vendor-b/quotes/expired.json (expiresAt 2026-12-01T00:00:00Z)
  const bExpiredBase = makeVendorBBase("vb-expired-2026-001", 2300);
  bExpiredBase.issuedAt = "2026-11-01T00:00:00Z";
  bExpiredBase.expiresAt = "2026-12-01T00:00:00Z";
  const bExpired = await signQuote(bExpiredBase, vendorBKeys.privateKeyJwk, signCanonical);
  writeJson(path.join(rootDir, "apps", "vendor-b", "quotes", "expired.json"), bExpired);

  // 5. vendor-b/quotes/ungrounded-claim.json (valid sig + valid digest, evidence lacks vegan proof -> ABSTAIN)
  const bUngroundedBase = makeVendorBBase("vb-ungrounded-2026-001", 2200);
  bUngroundedBase.offer.dietary = [
    {
      tag: "vegan",
      supported: true,
      evidenceUrl: `${vendorBOrigin}/evidence/menu-ungrounded.json#vegan`,
      evidenceDigestSha256: bUngroundedDigest,
    },
  ];
  const bUngrounded = await signQuote(bUngroundedBase, vendorBKeys.privateKeyJwk, signCanonical);
  writeJson(path.join(rootDir, "apps", "vendor-b", "quotes", "ungrounded-claim.json"), bUngrounded);

  // 6. vendor-b/quotes/wrong-issuer.json (signed with vendor-b key, claims vendor-a origin)
  const bWrongIssuerBase = makeVendorBBase("vb-wrong-issuer-2026-001", 2250);
  bWrongIssuerBase.issuer.origin = vendorAOrigin;
  bWrongIssuerBase.offer.dietary = [
    {
      tag: "vegan",
      supported: true,
      evidenceUrl: `${vendorAOrigin}/evidence/menu-2026.json#vegan`,
      evidenceDigestSha256: aMenuDigest,
    },
  ];
  bWrongIssuerBase.offer.accessibility = [
    {
      tag: "wheelchair_accessible",
      supported: true,
      evidenceUrl: `${vendorAOrigin}/evidence/venue-access.json`,
      evidenceDigestSha256: aAccessDigest,
    },
  ];
  const bWrongIssuer = await signQuote(bWrongIssuerBase, vendorBKeys.privateKeyJwk, signCanonical);
  writeJson(path.join(rootDir, "apps", "vendor-b", "quotes", "wrong-issuer.json"), bWrongIssuer);

  // 7. vendor-b/quotes/missing-consent.json (omits offer:accept from requiresUserConfirmationFor)
  const bMissingConsentBase = makeVendorBBase("vb-missing-consent-2026-001", 2350);
  bMissingConsentBase.consent = {
    scope: ["quote:read"],
    requiresUserConfirmationFor: ["payment:authorize"],
    piiMinimized: true,
  };
  const bMissingConsent = await signQuote(bMissingConsentBase, vendorBKeys.privateKeyJwk, signCanonical);
  writeJson(path.join(rootDir, "apps", "vendor-b", "quotes", "missing-consent.json"), bMissingConsent);

  // 8. vendor-b/quotes/unreachable-evidence.json (404 evidence URL -> ABSTAIN)
  const bUnreachableBase = makeVendorBBase("vb-unreachable-2026-001", 2150);
  bUnreachableBase.offer.dietary = [
    {
      tag: "vegan",
      supported: true,
      evidenceUrl: `${vendorBOrigin}/evidence/missing-menu-404.json#vegan`,
      evidenceDigestSha256: bMenuDigest,
    },
  ];
  const bUnreachable = await signQuote(bUnreachableBase, vendorBKeys.privateKeyJwk, signCanonical);
  writeJson(path.join(rootDir, "apps", "vendor-b", "quotes", "unreachable-evidence.json"), bUnreachable);

  console.log("Successfully wrote public keys and 8 signed quote fixtures.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

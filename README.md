# TrustReceipt

**Open Agentic Web Challenge** — *A signature verifies integrity, not truth.*

TrustReceipt is a deterministic, zero-LLM verification layer for the Open Agentic Web. Event organizers (buyers) collect signed catering quotes from independent vendor agent origins, verify origin-bound Ed25519 keys, canonical digests, timestamps, consent gates, raw-byte evidence provenance, and semantic claim proof directly in the browser via Web Crypto API, and export portable `TrustReceipt` JSON artifacts.

## Architecture

```text
Buyer Origin (:4100)
  ├── organizer_front_man ──▶ quote_verifier_agent
  ├── Comparison Desk UI (apps/buyer/index.html + site.js)
  ├── apps/buyer/site-actions.js
  │     ├── website_verify_vendor_quote ──▶ apps/buyer/verifier-bundle.js
  │     └── website_accept_verified_offer (irreversible + confirmation-gated)
  │
  ├── CORS GET ──▶ Vendor A (:4101) [Authentic]
  │                  ├── /.well-known/trustreceipt-keys.json
  │                  ├── /quotes/authentic.json
  │                  └── /evidence/{menu-2026.json, venue-access.json}
  │
  └── CORS GET ──▶ Vendor B (:4102) [Adversarial / Test Fixtures]
                     ├── /.well-known/trustreceipt-keys.json
                     ├── /quotes/{valid,tampered,expired,ungrounded-claim,wrong-issuer,missing-consent,unreachable-evidence}.json
                     └── /evidence/{menu-2026.json, menu-ungrounded.json, venue-access.json}
```

### Security & Trust Guarantees

1. **Origin-bound key pinning**: Quotes signed by an unpinned self-generated key are `REJECTED` (`issuer_key_pinned`).
2. **Evidence URL scheme, SSRF & origin lock**: Non-`http:`/`https:` schemes, private/metadata IPs, and cross-origin hijacked evidence URLs (unless explicitly in `trustedCertifierOrigins`) are `REJECTED`.
3. **Raw-byte evidence hashing + semantic proof check**: Evidence digests are hashed over raw UTF-8 bytes prior to `JSON.parse`. Even with a valid signature and valid digest, if the JSON document does not affirm the claimed dietary/accessibility tag, the verifier returns `ABSTAIN` (never `VERIFIED`).
4. **Acceptance gating**: `website_accept_verified_offer` is marked `irreversible` and strictly refuses acceptance unless a stored `VERIFIED`, unexpired `TrustReceipt` exists for that `quoteId` AND explicit user confirmation succeeds.
5. **Key hygiene**: User LLM API keys are never transmitted to vendor origins. Local signing private keys live exclusively in `.local-keys/` (gitignored) and are never shipped to browser assets.

## Commands

```powershell
# Run deterministic verifier unit tests
npm test

# Bundle packages/verifier for browser ESM (apps/buyer/verifier-bundle.js)
npm run build:browser

# Generate persistent local Ed25519 keys (.local-keys/) + public JWKs + 8 signed quote fixtures
npm run build:fixtures

# Regenerate fixtures for custom public HTTPS origins
node scripts/generate-signed-fixtures.mjs `
  --buyer-origin https://buyer.example `
  --vendor-a-origin https://vendor-a.example `
  --vendor-b-origin https://vendor-b.example

# Start the 3 local origins concurrently (:4100, :4101, :4102)
npm run dev:cluster

# Run end-to-end cross-origin HTTP verification across vendor-a + all 7 vendor-b modes
npm run verify:e2e

# Run the 36-scenario benchmark (dev-12 + frozen holdout-24) -> writes docs/BENCHMARK.md & eval/results/latest.json
npm run eval

# Run official Open Agentic Web Stage 1 conformance checker across all 3 origins
node scripts/run-conformance.mjs --local-site --chrome "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
```

## Multi-Origin Public HTTPS Deployment (`S2 site.https = PASS`)

Each app (`apps/buyer`, `apps/vendor-a`, `apps/vendor-b`) includes `_headers` (Cloudflare Pages / Netlify) and `vercel.json` (Vercel) so all public agentic, key-pinning, quote, and evidence JSON files serve with `Access-Control-Allow-Origin: *`.

```powershell
# 1. Configure all 3 public HTTPS origins and re-sign all quotes/keys
node scripts/configure-origins.mjs `
  --buyer https://trustreceipt-buyer.example `
  --vendor-a https://trustreceipt-vendor-a.example `
  --vendor-b https://trustreceipt-vendor-b.example

# 2. Deploy each folder (apps/buyer, apps/vendor-a, apps/vendor-b) to its own origin

# 3. Verify all 3 live HTTPS origins against the official Stage 1 checker
node C:\dev\agentic-web\conformance\check_site.mjs https://trustreceipt-buyer.example/
node C:\dev\agentic-web\conformance\check_site.mjs https://trustreceipt-vendor-a.example/
node C:\dev\agentic-web\conformance\check_site.mjs https://trustreceipt-vendor-b.example/

# Restore localhost defaults afterwards if needed
node scripts/configure-origins.mjs --reset-local
```

You can also override vendor origins at runtime in the buyer UI via `?vendorA=https://...&vendorB=https://...`.

## Benchmark

See [`docs/BENCHMARK.md`](./docs/BENCHMARK.md) for measured `dev-12` and frozen `holdout-24` evaluation results comparing TrustReceipt's deterministic verifier against the Signature+Schema-Only ablation baseline.

## Conformance Baseline

Stage 1 file and headless browser conformance checks are verified against sibling repository `cognizant-ai-labs/agentic-web` at commit `2775370` (aligned with the November 11 Stage 1 spec criteria).

## Licensing

- TrustReceipt original source code (`packages/*`, `scripts/*`, `eval/*`, app harness HTML/JS/manifests): **MIT License** — see [`LICENSE`](./LICENSE).
- Embedded Open Agentic Web reference browser runtime (`apps/*/runtime/`): **Apache License 2.0**, copyright Cognizant AI Lab (`cognizant-ai-labs/agentic-web`) — see [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).

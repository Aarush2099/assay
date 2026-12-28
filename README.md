# Assay

*Signatures prove integrity. Assay checks the claim.*

[Buyer Comparison Desk](https://assay-buyer.pages.dev/) · [Vendor A](https://assay-vendor-a.pages.dev/) · [Vendor B](https://assay-vendor-b.pages.dev/)

Cloudflare Pages direct uploads, planned through Jan 19, 2027. Click **Run Cross-Origin Assay**, switch B to `ungrounded-claim` and rerun. No key required.

**Peer probe** reads the public manifest and Ed25519 key list over HTTPS directly from the browser. It shows declared networks, router and peer policies, measured fetch times and JWK thumbprints. It sends no API key and does not follow redirects. An unreadable CORS response leaves publication unknown. Discovery never adds a trusted issuer.

Print a certificate from a receipt or a sandbox result. The page lists only the checks recorded before the verdict and identifies local edits. Open **Use verifier-bundle.js** in Peer probe for a six-line example. Keys 1–4 select modes and R starts a live run outside editable fields.

The waterfall measures each public fetch in the browser. Open **Tamper lab** to edit a local copy of Vendor A’s quote or evidence. Compare the signed and recomputed hashes. A changed menu can fail while the quote signature remains valid. **Holdout-30** runs the same case builder, verifier and baseline as the CLI. Select a row to see where verification stopped. Browser timing varies by device.

**A signature verifies integrity, not truth.** Eight deterministic check types cover schema, issuer origin, origin-pinned Ed25519 keys, signature and digest, expiry, consent, raw-byte evidence and constraints. Some repeat per document or constraint. Unsupported claims yield ABSTAIN. Acceptance requires a current VERIFIED receipt bound to the active constraints and explicit confirmation.

[Frozen holdout-30](docs/BENCHMARK.md) | Accuracy | False accepts | Median / p95
---|---|---|---
Assay | 30/30 | 0/24 | 0.95 / 2.51 ms
Signature + schema + budget | 10/30 | 20/24 | 0.57 / 0.80 ms

[Live Stage 1](docs/DEPLOYMENT_VERIFICATION.md) **3/3 PASS** including S2 HTTPS. The December 24 [checker 2775370](https://github.com/cognizant-ai-labs/agentic-web/tree/2775370/conformance) documents relaxed interpretations. Exact equivalence to the November 11 spec is unverified. P2 was INFO (skipped). P2 and LLM-only status here is `NOT_RUN_NO_API_KEY`.

[MIT](LICENSE) project · [Apache-2.0 runtime](THIRD_PARTY_NOTICES.md) · [Screenshots](docs/screenshots/) · [Demo](docs/DEMO_SCRIPT.md)


The original wire identifiers, manifest metadata and /.well-known/trustreceipt-keys.json remain unchanged for compatibility. Fonts are served locally under the SIL Open Font License in each app’s fonts directory.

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
4. **Acceptance gating**: `website_accept_verified_offer` is marked `irreversible` and strictly refuses acceptance unless a stored `VERIFIED`, unexpired `Assay` exists for that `quoteId` AND explicit user confirmation succeeds.
5. **Key hygiene**: User LLM API keys are never transmitted to vendor origins. Local signing private keys live exclusively in `.local-keys/` (gitignored) and are never shipped to browser assets.

## Commands

Install dependencies with `npm ci`. The published branch uses the live HTTPS origins. For a purely local reproduction, run `node scripts/configure-origins.mjs --reset-local` in a separate checkout before starting the cluster; do not push the localhost configuration over the deployed configuration.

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

# Run the 42-scenario benchmark (dev-12 + frozen holdout-30) -> writes docs/BENCHMARK.md & eval/results/latest.json
npm run eval

# Run official Open Agentic Web Stage 1 conformance checker across all 3 origins
node scripts/run-conformance.mjs --local-site --chrome "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
```

## Multi-Origin Public HTTPS Deployment (`S2 site.https = PASS`)

See [public deployment verification](docs/DEPLOYMENT_VERIFICATION.md) for the measured conformance results and deployed asset provenance.

Public demo: [Buyer / Comparison Desk](https://assay-buyer.pages.dev/) | [Vendor A](https://assay-vendor-a.pages.dev/) | [Vendor B](https://assay-vendor-b.pages.dev/). The deterministic comparison desk needs no API key; live model chat uses a visitor-provided key.

Each app (`apps/buyer`, `apps/vendor-a`, `apps/vendor-b`) includes `_headers` (Cloudflare Pages / Netlify) and `vercel.json` (Vercel) so all public agentic, key-pinning, quote, and evidence JSON files serve with `Access-Control-Allow-Origin: *`.

```powershell
# 1. Configure all 3 public HTTPS origins and re-sign all quotes/keys
node scripts/configure-origins.mjs `
  --buyer https://assay-buyer.pages.dev `
  --vendor-a https://assay-vendor-a.pages.dev `
  --vendor-b https://assay-vendor-b.pages.dev

# 2. Create independent byte-preserving archives from a committed configuration.
# Upload each ZIP to its corresponding Cloudflare Pages project (production).
git -c core.autocrlf=false archive --format=zip -o buyer.zip HEAD:apps/buyer
git -c core.autocrlf=false archive --format=zip -o vendor-a.zip HEAD:apps/vendor-a
git -c core.autocrlf=false archive --format=zip -o vendor-b.zip HEAD:apps/vendor-b
# Keep ZIPs outside the repo; do not upload .local-keys or node_modules.

# 3. Verify all 3 live HTTPS origins against the official Stage 1 checker
node C:\dev\agentic-web\conformance\check_site.mjs https://assay-buyer.pages.dev/
node C:\dev\agentic-web\conformance\check_site.mjs https://assay-vendor-a.pages.dev/
node C:\dev\agentic-web\conformance\check_site.mjs https://assay-vendor-b.pages.dev/

# Restore localhost defaults afterwards if needed
node scripts/configure-origins.mjs --reset-local
```

You can also override vendor origins at runtime in the buyer UI via `?vendorA=https://...&vendorB=https://...`.

The evidence JSON files are byte-bound by signatures; preserve LF line endings when generating and packaging them. `apps/vendor-b/evidence/404.html` makes Cloudflare return HTTP 404 for absent evidence instead of its SPA fallback. This preserves the unreachable-evidence ABSTAIN case without changing verification.

## Benchmark

See [`docs/BENCHMARK.md`](./docs/BENCHMARK.md) for measured `dev-12` and frozen `holdout-30` evaluation results comparing Assay's deterministic verifier against the Signature+Schema-Only ablation baseline.

## Conformance Baseline

Stage 1 file and headless browser conformance checks are verified against sibling repository `cognizant-ai-labs/agentic-web` at commit `2775370`.

## Licensing

- Assay original source code (`packages/*`, `scripts/*`, `eval/*`, app harness HTML/JS/manifests): **MIT License** — see [`LICENSE`](./LICENSE).
- Embedded Open Agentic Web reference browser runtime (`apps/*/runtime/`): **Apache License 2.0**, copyright Cognizant AI Lab (`cognizant-ai-labs/agentic-web`) — see [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).

# Public HTTPS deployment verification - 2026-12-26

## Live origins

| Origin | Production URL | Cloudflare deployment | Official Stage 1 | HTTPS |
| --- | --- | --- | --- | --- |
| Buyer | https://trustreceipt-buyer.pages.dev/ | `88c9321a` | PASS | PASS |
| Vendor A | https://trustreceipt-vendor-a.pages.dev/ | `4b079e8e` | PASS | PASS |
| Vendor B | https://trustreceipt-vendor-b.pages.dev/ | `9e5e5fd7` | PASS | PASS |

All three production deployments were confirmed successful. Buyer and Vendor A app trees are unchanged from commit `f4660fe`; Vendor B includes the deployment-specific missing-evidence 404 page at `9147dab`. Cloudflare Pages uses direct ZIP uploads, not a Git integration; future source changes must be redeployed explicitly. Public app archives contain committed app files only. Verified 157 served files against the intended archive bytes (48 buyer, 51 vendor A, 58 vendor B), excluding Cloudflare's consumed `_headers` and custom 404 control. Required cross-origin JSON headers matched. The missing evidence URL returned HTTP 404 with CORS.

## Verification results

- Independent `npm test`: 25/25 passed.
- `npm run check:deploy`: PASS, all three self-contained.
- `.local-keys/`: no tracked files. No private signing keys or model credentials were deployed.
- Official browser checker `cognizant-ai-labs/agentic-web` commit `2775370b561495317472a1edaf879d1dbf28f353`: all 3 public sites reported overall PASS; `S2 site.https` PASS at every origin. `P2 page.model` remains INFO skipped (no key). This is not proof of a real model call. Vendor sites have no irreversible action, so their P4 check is informational.
- Live E2E: all assertions passed, including actual vendor-origin fetch, pinned keys, digest/signature, provenance and consent. Authentic A verified and accepted; tampered/expired/wrong issuer/missing consent/over budget rejected; ungrounded/unreachable evidence abstained; valid B at raised budget verified and accepted; stale budget tightened after verification blocked acceptance. Wrong issuer checked against Vendor A also failed issuer pinning. Acceptance is a demonstration, not a real purchase.
- Independently exercised the public Buyer Comparison Desk in a web browser without a model key: authentic A VERIFIED, tampered B REJECTED (accept blocked), and unreachable B ABSTAIN (accept blocked).

## Reproduce

Clone the public repository. Run `npm ci`, `npm test`, and `npm run check:deploy`. The main branch is configured for the published HTTPS origins; `npm run verify:e2e` uses those origins (it also starts local servers). Do not run `--reset-local` in the deployment checkout unless intentionally switching to local operation. The deployment archive command in the README disables Git's automatic CRLF conversion; `.gitattributes` maintains LF for signed evidence JSON. Vendor B's scoped 404 page avoids the hosting SPA fallback. Neither correction relaxes cryptographic verification.

For Stage 1: clone the official checker into a sibling `agentic-web` directory, check out `2775370`, install its stated dependencies, and run `node ../agentic-web/conformance/check_site.mjs <production-url>` separately for each origin. A real-model check needs a valid `CONFORMANCE_OTARI_API_KEY` or suitable supported provider configuration; do not place keys in source or logs.

Keep the public sites available without access restrictions through the judging period, ending January 19, 2027 at 06:30 IST. Do not regenerate signed fixture contents or change origins without rerunning live verification.

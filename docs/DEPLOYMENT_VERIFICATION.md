# Assay HTTPS verification

## Wave 1

Buyer build 567ecc77f577b2f657c7f4e66519186a4715a33f passed the keyless official checker on its Pages preview. The production upload used the same 60-file Git archive. Both vendors stayed unchanged. The three canonical origins passed Stage 1 including S2 after release. P2 was skipped. Live E2E passed. Browser replays at 1280×800 and 1440×900 matched both frozen verdict columns for all 30 cases. The baseline checks signature, basic schema and the budget ceiling.

## Historical migration · 2026-12-27

## Live origins

| Origin | Production URL | Cloudflare deployment | Official Stage 1 | HTTPS |
| --- | --- | --- | --- | --- |
| Buyer | https://assay-buyer.pages.dev/ | `8b836fc3` | PASS | PASS |
| Vendor A | https://assay-vendor-a.pages.dev/ | `27307caa` | PASS | PASS |
| Vendor B | https://assay-vendor-b.pages.dev/ | `3f209b68` | PASS | PASS |

Cloudflare Pages serves three independent direct uploads from commit `29cd6ca178d8912887126361969b30b5764cd03f`. All 182 archive entries matched the committed app files (56 buyer, 59 Vendor A, 67 Vendor B). We compared 36 live files with the archives and checked cross-origin JSON headers. Future app changes require explicit uploads. The original three projects remain independent.

The buyer checker initially failed to fetch a required file. A fresh run read the manifest, links and network over HTTPS with HTTP 200 and passed. These results cover the December 24 reference checker only. Equivalence with the November 11 criteria remains unverified.

## Verification results

- Independent `npm test`: 25/25 passed.
- `npm run check:deploy`: PASS, all three self-contained.
- `.local-keys/`: no tracked files. No private signing keys or model credentials were deployed.
- Official browser checker `cognizant-ai-labs/agentic-web` commit `2775370b561495317472a1edaf879d1dbf28f353`: all 3 public sites reported overall PASS; `S2 site.https` PASS at every origin. `P2 page.model` remains INFO skipped (no key). This is not proof of a real model call. Vendor sites have no irreversible action, so their P4 check is informational.
- Live E2E: all assertions passed, including actual vendor-origin fetch, pinned keys, digest/signature, provenance and consent. Authentic A verified and accepted; tampered/expired/wrong issuer/missing consent/over budget rejected; ungrounded/unreachable evidence abstained; valid B at raised budget verified and accepted; stale budget tightened after verification blocked acceptance. Wrong issuer checked against Vendor A also failed issuer pinning. Acceptance is a demonstration, not a real purchase.
- Independently exercised the public Buyer Comparison Desk in a web browser without a model key: authentic A VERIFIED, tampered B REJECTED (accept blocked), and ungrounded B ABSTAIN (accept blocked).

## Reproduce

Clone the public repository. Run `npm ci`, `npm test`, and `npm run check:deploy`. The main branch is configured for the published HTTPS origins; `npm run verify:e2e` uses those origins (it also starts local servers). Do not run `--reset-local` in the deployment checkout unless intentionally switching to local operation. The deployment archive command in the README disables Git's automatic CRLF conversion; `.gitattributes` maintains LF for signed evidence JSON. Vendor B's scoped 404 page avoids the hosting SPA fallback. Neither correction relaxes cryptographic verification.

For Stage 1: clone the official checker into a sibling `agentic-web` directory, check out `2775370`, install its stated dependencies, and run `node ../agentic-web/conformance/check_site.mjs <production-url>` separately for each origin. A real-model check needs a valid `CONFORMANCE_OTARI_API_KEY` or suitable supported provider configuration; do not place keys in source or logs.

Keep the public sites available without access restrictions through the judging period, ending January 19, 2027 at 06:30 IST. Do not regenerate signed fixture contents or change origins without rerunning live verification.

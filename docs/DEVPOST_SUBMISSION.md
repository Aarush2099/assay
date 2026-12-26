# Assay
## Tagline
Signatures prove integrity. Assay checks the claim.

## Inspiration
A caterer can sign a promise to serve vegan food and link a menu that never mentions it. Should an agent accept that offer for eighty guests?

## What it does
Click Run Cross-Origin Assay in the buyer desk. Compare the rejected $1,850 tampered offer with the verified $2,400 quote. Switch B to ungrounded-claim and rerun. The signature passes but the evidence falls short. The desk abstains, blocks acceptance and explains why. Export either decision as JSON.

## How we built it
Assay connects a buyer and two vendors on separate HTTPS origins. The buyer fetches quotes, keys and evidence across origins. The browser runs 8 check categories. The authentic receipt shows 11 rows because evidence and constraint checks repeat. Acceptance checks expiry and current constraints and requires confirmation. No payment is made.

## Challenges
Windows LF to CRLF conversion changed evidence bytes while leaving the menu readable. We pinned LF in Git and preserved bytes across Cloudflare Pages uploads. Origin-pinned Ed25519 verification prevents a quote from declaring its own key trustworthy.

## Accomplishments
All three live sites passed Stage 1 (3/3), including HTTPS, with the official December 24, 2026 reference checker (2775370). Equivalence to the November 11 specification remains unverified.

On frozen holdout-30, Assay classified 30/30 cases correctly. The false-accept rate (FAR) was 0/24 versus 20/24 for the signature + schema baseline. Verifier latency was 0.95 ms median / 2.51 ms p95. The real model check and LLM-only baseline remain unrun.

## What we learned
A signature verifies integrity, not truth. Separating contradictions from gaps tells an organizer when to reject an offer and when to ask for proof.

## What's next
Test ambiguous menus and run the model comparison when credits are available.

## Built With
JavaScript, TypeScript, Web Crypto, Ed25519, Node.js, Vitest, Open Agentic Web, Cloudflare Pages

## Live links
[Buyer](https://trustreceipt-buyer.pages.dev/) · [Vendor A](https://trustreceipt-vendor-a.pages.dev/) · [Vendor B](https://trustreceipt-vendor-b.pages.dev/) · [Source](https://github.com/Aarush2099/trustreceipt)

# TrustReceipt
## Tagline
Verify the evidence before your agent accepts a quote.

## Inspiration
A caterer can sign a promise to serve vegan food and link a menu that never mentions it. Should an agent accept that offer for eighty guests?

## What it does
Run verification in the buyer desk. Compare the rejected $1,850 tampered offer with the verified $2,400 quote. Switch B to ungrounded-claim and rerun. The signature passes but the evidence falls short. The desk abstains, blocks acceptance and explains why. Export either decision as JSON.

## How we built it
Three HTTPS sites publish agent networks. The buyer fetches quotes, keys and evidence across origins. Eight deterministic check types run in the browser. Acceptance checks expiry and current constraints and requires confirmation. No payment is made.

## Challenges
Windows LF to CRLF conversion changed evidence bytes while leaving the menu readable. We pinned LF in Git and preserved bytes across Cloudflare Pages uploads. Origin-pinned Ed25519 verification prevents a quote from declaring its own key trustworthy.

## Accomplishments
Three of three live sites passed Stage 1 including HTTPS. On frozen holdout-30 the verifier classified 30/30 correctly with 0/24 false accepts versus 20/24 for signature and schema alone. The real model check and LLM-only baseline remain unrun.

## What we learned
A signature verifies integrity, not truth. Separating contradictions from gaps tells an organizer when to reject an offer and when to ask for proof.

## What's next
Test ambiguous menus and run the model comparison when credits are available.

## Built With
JavaScript, TypeScript, Web Crypto, Ed25519, Node.js, Vitest, Open Agentic Web, Cloudflare Pages

## Live links
[Buyer](https://trustreceipt-buyer.pages.dev/) · [Vendor A](https://trustreceipt-vendor-a.pages.dev/) · [Vendor B](https://trustreceipt-vendor-b.pages.dev/) · [Source](https://github.com/Aarush2099/trustreceipt)

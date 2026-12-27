# Assay | Human narration · 1:45

[Open the buyer](https://assay-buyer.pages.dev/)

**0:00–0:25 · Run Live assay**

I need catering for eighty guests, a vegan menu and wheelchair access. My budget is twenty-five hundred dollars. Watch the buyer fetch quotes, public keys and evidence from two independent vendors. The timer measures this run. The verifier never needs a model call.

**0:25–0:45 · Expand the ledger, then run ungrounded-claim**

The cheaper offer fails verification. I can’t accept it. Now the signature passes, but the menu gives me no proof. Assay abstains. Vendor A clears eleven rows across eight check categories. Even then, I have to confirm before accepting. I can export the receipt.

**0:45–1:15 · Tamper lab**

This is a local copy. Take one dollar off the price. Look at the changed canonical bytes and the new hash. The signature fails. Now corrupt one menu byte instead. The signature still passes, but the evidence digest fails. Neither edit reaches a vendor.

**1:15–1:45 · Run Holdout-30, select the spoofed key**

The baseline checks schema, signature and budget. It trusts this self-declared key. Assay checks the issuing origin. On thirty frozen cases, Assay got all thirty right and accepted none of the twenty-four unsafe cases. The baseline accepted twenty. The source and the three HTTPS checks are linked in the repository.

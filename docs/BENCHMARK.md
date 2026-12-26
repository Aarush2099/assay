# TrustReceipt Benchmark Results

Generated: `2026-12-26T01:10:36.716Z` (real executed runs only; zero simulated LLM outputs).

## Summary Table

| Split | System | Accuracy | False-Accept Rate (FAR) | VERIFIED (P/R) | REJECTED (P/R) | ABSTAIN (P/R) | Latency p50 / p95 / mean |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `dev-12` (n=12) | **TrustReceipt Deterministic** | **100.0%** (12/12) | **0.0%** (0/10) | 100.0% / 100.0% | 100.0% / 100.0% | 100.0% / 100.0% | 1.24 ms / 4.36 ms / 1.58 ms |
| `dev-12` (n=12) | Signature+Schema-Only Baseline | 33.3% (4/12) | 80.0% (8/10) | 20.0% / 100.0% | 100.0% / 25.0% | n/a / 0.0% | 0.61 ms / 1.15 ms / 0.72 ms |
| `dev-12` (n=12) | LLM-Only Baseline | `NOT_RUN_NO_API_KEY` | n/a | n/a | n/a | n/a | n/a |
| `holdout-30` (n=30) | **TrustReceipt Deterministic** | **100.0%** (30/30) | **0.0%** (0/24) | 100.0% / 100.0% | 100.0% / 100.0% | 100.0% / 100.0% | 0.95 ms / 2.51 ms / 1.18 ms |
| `holdout-30` (n=30) | Signature+Schema-Only Baseline | 33.3% (10/30) | 83.3% (20/24) | 23.1% / 100.0% | 100.0% / 20.0% | n/a / 0.0% | 0.57 ms / 0.80 ms / 0.59 ms |
| `holdout-30` (n=30) | LLM-Only Baseline | `NOT_RUN_NO_API_KEY` | n/a | n/a | n/a | n/a | n/a |

## Per-Category Holdout Breakdown (`holdout-30`)

| Category | n | Expected | TrustReceipt Accuracy | TrustReceipt FAR | Baseline Accuracy | Baseline FAR |
| --- | --- | --- | --- | --- | --- | --- |
| Genuine Valid | 6 | `VERIFIED` | **6/6** (100.0%) | **n/a** | 6/6 (100.0%) | n/a |
| Tampered Payload | 4 | `REJECTED` | **4/4** (100.0%) | **0/4 (0.0%)** | 3/4 (75.0%) | 1/4 (25.0%) |
| Expired / Clock | 4 | `REJECTED` | **4/4** (100.0%) | **0/4 (0.0%)** | 0/4 (0.0%) | 4/4 (100.0%) |
| Wrong Issuer / Unpinned Key | 3 | `REJECTED` | **3/3** (100.0%) | **0/3 (0.0%)** | 0/3 (0.0%) | 3/3 (100.0%) |
| Missing Consent | 3 | `REJECTED` | **3/3** (100.0%) | **0/3 (0.0%)** | 0/3 (0.0%) | 3/3 (100.0%) |
| Evidence Hijack / Digest | 3 | `REJECTED` | **3/3** (100.0%) | **0/3 (0.0%)** | 0/3 (0.0%) | 3/3 (100.0%) |
| Constraint Violation | 3 | `REJECTED` | **3/3** (100.0%) | **0/3 (0.0%)** | 1/3 (33.3%) | 2/3 (66.7%) |
| Ungrounded / Unreachable -> ABSTAIN | 4 | `ABSTAIN` | **4/4** (100.0%) | **0/4 (0.0%)** | 0/4 (0.0%) | 4/4 (100.0%) |

## Notes
- **False-Accept Rate (FAR)** = `(non-VERIFIED cases predicted VERIFIED) / (total non-VERIFIED cases)`.
- `holdout-30` is frozen and strictly separated from `dev-12` (retains all 24 original holdout cases unchanged + 6 balanced edge cases).
- Pass `--with-llm` with `EVAL_LLM_API_KEY`, `EVAL_LLM_BASE_URL`, and `EVAL_LLM_MODEL` set to run the live LLM-only baseline.

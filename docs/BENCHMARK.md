# TrustReceipt Benchmark Results

Generated: `2026-12-26T00:46:17.517Z` (real executed runs only; zero simulated LLM outputs).

## Summary Table

| Split | System | Accuracy | False-Accept Rate (FAR) | VERIFIED (P/R) | REJECTED (P/R) | ABSTAIN (P/R) | Latency p50 / p95 / mean |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `dev-12` (n=12) | **TrustReceipt Deterministic** | **100.0%** (12/12) | **0.0%** (0/10) | 100.0% / 100.0% | 100.0% / 100.0% | 100.0% / 100.0% | 1.40 ms / 4.65 ms / 1.60 ms |
| `dev-12` (n=12) | Signature+Schema-Only Baseline | 33.3% (4/12) | 80.0% (8/10) | 20.0% / 100.0% | 100.0% / 25.0% | n/a / 0.0% | 0.59 ms / 1.18 ms / 0.68 ms |
| `dev-12` (n=12) | LLM-Only Baseline | `NOT_RUN_NO_API_KEY` | n/a | n/a | n/a | n/a | n/a |
| `holdout-24` (n=24) | **TrustReceipt Deterministic** | **100.0%** (24/24) | **0.0%** (0/21) | 100.0% / 100.0% | 100.0% / 100.0% | 100.0% / 100.0% | 0.87 ms / 1.71 ms / 0.94 ms |
| `holdout-24` (n=24) | Signature+Schema-Only Baseline | 25.0% (6/24) | 85.7% (18/21) | 14.3% / 100.0% | 100.0% / 16.7% | n/a / 0.0% | 0.54 ms / 0.67 ms / 0.55 ms |
| `holdout-24` (n=24) | LLM-Only Baseline | `NOT_RUN_NO_API_KEY` | n/a | n/a | n/a | n/a | n/a |

## Notes
- **False-Accept Rate (FAR)** = `(non-VERIFIED cases predicted VERIFIED) / (total non-VERIFIED cases)`.
- `holdout-24` is frozen and strictly separated from `dev-12`.
- Pass `--with-llm` with `EVAL_LLM_API_KEY`, `EVAL_LLM_BASE_URL`, and `EVAL_LLM_MODEL` set to run the live LLM-only baseline.

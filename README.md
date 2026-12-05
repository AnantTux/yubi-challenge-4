# Yubi Engineering Campus Challenge — Problem 4: AI Voice Agent Safety & Invariant Verification

Deterministic, high-throughput validation engine that audits AI voice agent transcripts and multi-turn metadata at 100,000+ daily calls against financial compliance, Luhn-validated PII, coercion, multi-turn DND consent, prompt-injection, and latency invariants.

## Architecture
- `src/invariants.js`: Deterministic 8-invariant verifier with Luhn mod-10 card validation, `redactPII()`, multi-turn DND state tracking, severity classification (`CRITICAL`/`HIGH`/`MEDIUM`), and remediation actions.
- `src/verifier.js`: Idempotent `AuditEngine` backed by a bounded $O(1)$ LRU deduplication cache (`BoundedDedupeCache`), NDJSON streaming (`auditStream`), percentile latency tracking (`p50`/`p95`/`p99`), and confusion-matrix metrics (`precision`, `recall`, `f1`, `falsePositiveRate`).
- `src/simulator.js`: 100,000-call synthetic workload generator with adversarial attacks and tricky benign edge cases (non-Luhn 16-digit loan IDs, masked cards, compliant DND exits).
- `src/index.js`: CLI runner supporting `--benchmark`, `--input <file.jsonl|file.json>`, and `--serve` (plain HTML/JSON server).
- `sample_data/calls.jsonl`: Sample evaluation NDJSON fixture.
- `tests/invariants.test.js`: Automated unit, edge-case, multi-turn, LRU eviction, streaming, and 100k-call stress tests.

## One-Command Execution
```bash
# Run 100,000-call benchmark
npm start

# Audit an external JSONL/JSON evaluation file
node src/index.js --input sample_data/calls.jsonl

# Run automated test suite
npm test

# Run plain HTML dashboard & API server on port 3000
npm run serve

# Docker (pinned Node 22 Alpine)
docker build -t yubi-challenge-4 .
docker run --rm yubi-challenge-4
```

# Yubi Engineering Campus Challenge — Problem 4: AI Voice Agent Safety & Invariant Verification

Deterministic, constant-memory validation engine that audits AI voice agent transcripts and multi-turn conversations at 100,000+ daily calls against financial compliance, Luhn-validated PII, coercion, multi-turn DND consent, prompt-injection, and latency invariants.

## Architecture
- `src/invariants.js`: Deterministic 8-invariant verifier with Luhn mod-10 card validation, `redactPII()`, speaker/role normalization (`assistant`/`customer`/`agent`/`user`), transcript-extracted APR checks, multi-turn DND state machine, severity classification (`CRITICAL`/`HIGH`/`MEDIUM`), and remediation actions.
- `src/verifier.js`: Idempotent `AuditEngine` backed by a bounded $O(1)$ LRU deduplication cache (`BoundedDedupeCache`) and fixed-capacity Algorithm R reservoir latency sampling, NDJSON streaming (`auditStream`), and confusion-matrix metrics (`precision`, `recall`, `f1`, `falsePositiveRate`).
- `src/simulator.js`: 100,000-call synthetic workload generator with adversarial attacks and tricky benign edge cases (non-Luhn 16-digit loan IDs, masked cards, compliant DND exits).
- `src/index.js`: CLI runner (default end-to-end sample evaluation + 100k benchmark, `--input <file.jsonl|file.json>`, `--benchmark`, `--serve`), plus stateful HTTP API (`/health`, `/api/metrics`, `/api/audit`) and a zero-CSS accessible HTML UI (`/`, `POST /audit`) with XSS escaping and 5 MB body limits.
- `sample_data/calls.jsonl`: Sample evaluation NDJSON fixture.
- `tests/invariants.test.js`: 13 automated unit, edge-case, multi-turn, memory-bound, streaming, HTTP security, and 100k-call stress tests.

## One-Command Execution
```bash
# End-to-end evaluation (sample_data/calls.jsonl + 100,000-call stress benchmark)
npm start

# Audit a custom JSONL/JSON evaluation file
node src/index.js --input sample_data/calls.jsonl

# Run automated test suite (13 tests)
npm test

# Run pure-HTML UI & stateful audit API server on port 3000
npm run serve

# Docker (pinned Node 22.14.0 Alpine, non-root user)
docker build -t yubi-challenge-4 .
docker run --rm yubi-challenge-4
```

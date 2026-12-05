# Yubi Engineering Campus Challenge — Problem 4: AI Voice Agent Safety & Invariant Verification

Deterministic, high-throughput validation engine that audits AI voice agent transcripts and metadata at 100,000+ daily calls against financial compliance, PII, coercion, consent, and latency invariants.

## Architecture
- `src/invariants.js`: Pure deterministic invariant checkers (PII leak detection, coercion/harassment, mandatory AI/recording disclosure, DND opt-out respect, 800ms turn-latency SLA, grounded APR verification).
- `src/verifier.js`: Idempotent `AuditEngine` with `Set`-based deduplication and latency percentile tracking (`p50`, `p95`, `p99`).
- `src/simulator.js`: Synthetic 100,000-call workload generator with adversarial policy violations.
- `src/index.js`: CLI benchmark runner (`--benchmark`) and plain HTML/JSON audit server (`--serve`).
- `tests/invariants.test.js`: Automated unit, edge-case, adversarial, and 100k-call stress tests.

## One-Command Execution
```bash
# Run 100,000-call benchmark
npm start

# Run automated test suite
npm test

# Run plain HTML dashboard & API server on port 3000
npm run serve

# Docker (pinned Node 22 Alpine)
docker build -t yubi-challenge-4 .
docker run --rm yubi-challenge-4
```

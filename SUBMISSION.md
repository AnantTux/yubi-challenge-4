**Submission Header:** Problem 4 – AI Voice Agent Safety & Invariant Verification  
**Candidate Name:** Anant Kaurav  
**Institution & Roll Identifier:** Vellore Institute of Technology, Bhopal | 23BCE11055  
**GitHub Repository Link:** https://github.com/AnantTux/yubi-challenge-4  
**Target Commit Hash:** [Exact 7-to-40 character SHA]  

## 1. Problem Definition
Autonomous AI voice agents handling 100,000+ daily financial calls risk regulatory violations, unmasked PII exposure, coercive debt-collection language, ignored DND opt-outs, latency SLA breaches, and hallucinated interest rates. The goal is a deterministic, high-throughput verification engine that continuously audits every call against strict safety invariants.

## 2. Solution Approach with Use Case
- **Step-by-step flow:**
  1. Ingest call transcripts and metadata via CLI batch (`npm start`) or HTTP (`POST /api/audit`).
  2. Deduplicate `callId`s to guarantee idempotent auditing.
  3. Run deterministic invariant checks per call.
  4. Aggregate pass/fail counts, violation breakdowns, and `p50`/`p95`/`p99` latencies, exposed via JSON (`/api/metrics`) and a plain HTML dashboard (`/`).
- **Decision Trade-off:** Chose zero-dependency Node.js 22+ ESM over a heavy Spring Boot/external-DB stack to guarantee instant, reproducible container builds and sub-millisecond per-call verification.

## 3. User Interface Design
A minimal, zero-CSS semantic HTML dashboard served at `http://localhost:3000/` (`npm run serve`) displays the 100,000-call benchmark summary, latency percentiles, and JSON violation breakdown.

## 4. System Architecture & Technical Approach
- **Invariant Engine (`src/invariants.js`):** Evaluates 6 deterministic rules:
  1. `INV_PII_LEAK`: Regex matching for unmasked Aadhaar, PAN, Credit Card, and CVV/PIN/OTP.
  2. `INV_COERCION_DETECTED`: Blocks abusive/threatening debt-collection phrases.
  3. `INV_MISSING_DISCLOSURE`: Verifies AI & recording disclosure in the opening turn.
  4. `INV_OPT_OUT_IGNORED`: Enforces immediate halt when `userOptedOut` is true.
  5. `INV_LATENCY_SLA_BREACH`: Flags turns exceeding 800ms.
  6. `INV_APR_HALLUCINATION`: Ensures `|quotedApr - approvedApr| <= 0.01`.
- **Audit Engine (`src/verifier.js`):** Uses a `Set` for $O(1)$ idempotency and pre-compiled RegExp patterns for predictable $O(N)$ throughput.

## 5. Invariants, Concurrency & Edge Conditions
- **Guaranteed Invariants:** Zero duplicate audits per `callId`, deterministic pass/fail outcomes, and strict schema validation for malformed/missing `callId` payloads.
- **Tested Edge Cases:** Multi-violation calls (PAN + Aadhaar), opt-out + latency breaches, APR drift, and duplicate `callId` replay.

## 6. Empirical Benchmarks & Performance Metrics
- **Environment:** Node.js v26.13.1 on Windows (single-threaded event loop, zero external dependencies).
- **100,000-Call Synthetic Benchmark (`npm start`):**
  - Total Time: **94.55 ms**
  - Throughput: **1,057,607 calls/sec**
  - Latency: **p50 = 0.0005 ms**, **p95 = 0.0008 ms**, **p99 = 0.0015 ms**
  - Accuracy on Synthetic Adversarial Set: **88,000 passed / 12,000 failed** (4,000 PAN leaks, 4,000 coercion, 4,000 APR hallucinations).
- **Automated Test Suite (`npm test`):** **8/8 tests passing** in 209.6 ms.

## 7. Trade-Off Analysis & Scalability Limits
- **Trade-off:** In-memory `Set` deduplication and synchronous regex evaluation maximize throughput but bound state to a single process.
- **10× Scale Bottleneck & Remediation:** At 1,000,000+ calls/day, an unbounded in-memory `Set` will grow linearly in RAM. Remediation: shard ingestion across worker threads/BullMQ queues backed by a Redis Bloom filter or TTL-bounded Redis `SET` for distributed deduplication.

## 8. AI Assistance Audit Log (Mandatory)
- **LLM/Tools Used:** Antigravity AI coding assistant.
- **Flawed Logic Diagnosed & Fixed:** Initial regex-based APR checks risked false positives on unrelated percentages in transcripts; fixed by comparing structured `quotedApr` against `approvedApr` with a `0.01` floating-point tolerance.

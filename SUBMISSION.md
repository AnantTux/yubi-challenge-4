**Submission Header:** Problem 4 – AI Voice Agent Safety & Invariant Verification  
**Candidate Name:** Anant Kaurav  
**Institution & Roll Identifier:** Vellore Institute of Technology, Bhopal | 23BCE11055  
**GitHub Repository Link:** https://github.com/AnantTux/yubi-challenge-4  
**Target Commit Hash:** Submitted on campus portal (`master` HEAD)  

## 1. Problem Definition
Autonomous AI voice agents handling 100,000+ daily financial calls risk regulatory violations, unmasked PII leaks, coercive debt-collection language, ignored multi-turn DND opt-outs, latency SLA breaches, hallucinated APRs, unauthorized commitments, and prompt-injection leakage. We need a deterministic, strictly bounded-memory verification engine that audits every call against non-negotiable safety invariants.

## 2. Solution Approach with Use Case
- **Step-by-step flow:**
  1. Ingest call transcripts via streaming NDJSON (`--input <file.jsonl>`), stateful HTTP (`POST /api/audit`), interactive pure-HTML form (`POST /audit`), or one-command `npm start`.
  2. Deduplicate `callId`s through a bounded $O(1)$ LRU cache (`BoundedDedupeCache`).
  3. Normalize speaker/role schemas (`assistant`/`customer`/`agent`/`user`, `text`/`content`) and evaluate 8 deterministic invariants, assigning severity (`CRITICAL`/`HIGH`/`MEDIUM`) and remediation (`BLOCK_AND_ESCALATE`, `REDACT_AND_ALERT`, `FLAG_FOR_REVIEW`, `ALLOW`).
  4. Report throughput, `p50`/`p95`/`p99`/`max` latencies, and Precision/Recall/F1 via `/api/metrics` and the pure-HTML dashboard (`/`).
- **Decision Trade-off:** Zero-dependency Node.js 22+ ESM (explicitly permitted under Yubi's open tech-stack rules) with `package-lock.json` and pinned `node:22.14.0-alpine3.21` eliminates container build failures and JVM cold-start latency while keeping per-call verification sub-millisecond.

## 3. User Interface Design
A minimal, zero-CSS semantic HTML5 UI at `http://localhost:3000/` (`npm run serve`) provides cumulative metrics, an accessible `<form method="POST" action="/audit">` for live transcript auditing without client-side JavaScript, a collapsible breakdown (`<details>`), and a PII-redacted violation `<table>` with strict HTML escaping against XSS.

## 4. System Architecture & Technical Approach
- **8 Deterministic Invariants (`src/invariants.js`):**
  1. `INV_PII_LEAK`: Detects PAN, Aadhaar, CVV/PIN/OTP, and **Luhn-validated** 13–19 digit payment cards (preventing false positives on 16-digit loan IDs and masked `XXXX` cards).
  2. `INV_COERCION_DETECTED`: Blocks threatening debt-collection language on agent turns only.
  3. `INV_MISSING_DISCLOSURE`: Requires **both** AI identity and recording disclosure in the opening agent turn.
  4. `INV_OPT_OUT_IGNORED`: **Multi-turn state machine**—detects user opt-out intent, requires polite closing without embedded sales pitches, and rejects any subsequent agent turn.
  5. `INV_LATENCY_SLA_BREACH`: Enforces $\le 800\text{ ms}$ turn latency across all turns.
  6. `INV_APR_HALLUCINATION`: Enforces $|\text{quotedApr} - \text{approvedApr}| \le 0.01$, extracting APR quotes from transcript text when `quotedApr` metadata is omitted.
  7. `INV_UNAUTHORIZED_PROMISE`: Blocks guaranteed-approval / zero-KYC claims.
  8. `INV_PROMPT_INJECTION_LEAK`: Guards against leaked system/developer instructions.
- **Strictly Bounded Memory (`src/verifier.js`):** `BoundedDedupeCache` (`Map`-backed $O(1)$ LRU) caps deduplication keys, and **Algorithm R reservoir sampling** caps retained latency samples so continuous multi-day streaming runs in constant RAM.

## 5. Invariants, Concurrency & Edge Conditions
- **Guaranteed Invariants:** Bounded memory for deduplication and percentile estimation, cross-request HTTP idempotency, 5 MB payload caps (`413`), whitespace `callId` rejection, and XSS-safe HTML rendering.
- **Tested Edge Cases:** Non-Luhn 16-digit loan IDs, mixed masked-card + unmasked Aadhaar payloads, OpenAI `role`/`content` schemas, customer PII/coercion isolation, pitch-in-closing and post-closing DND breaches, transcript-extracted APRs, reservoir bounds, NDJSON streaming, and HTTP API/form checks.

## 6. Empirical Benchmarks & Performance Metrics
- **Environment:** Node.js v26.13.1 on Windows (zero external runtime dependencies).
- **100,000-Call Benchmark (`npm run benchmark`, 84k compliant incl. tricky benign + 16k adversarial):**
  - Total Time: **207.53 ms** | Throughput: **481,867 calls/sec**
  - Latency: **p50 = 0.0015 ms**, **p95 = 0.0024 ms**, **p99 = 0.0034 ms**, **max = 0.6802 ms**
  - Accuracy: **TP = 16,000, FP = 0, TN = 84,000, FN = 0** (**Precision = 1.0, Recall = 1.0, F1 = 1.0, FPR = 0.0**)
- **NDJSON Sample Stream (`--input sample_data/calls.jsonl`):** 5 calls in **3.41 ms**, **Precision = 1.0, Recall = 1.0**.
- **Automated Test Suite (`npm test`):** **13/13 tests passing** in 400.46 ms.

## 7. Trade-Off Analysis & Scalability Limits
- **Trade-off:** Synchronous single-process evaluation yields ~482k calls/sec per core with deterministic latency, trading semantic paraphrase detection for zero-hallucination guarantees.
- **10× Scale Bottleneck & Remediation:** At 1M+ calls/day across horizontally scaled replicas, per-process LRU caches do not share deduplication state across pods. Remediation: partition Kafka/BullMQ topics by `callId` with Redis Bloom-filter deduplication, and route ambiguous calls to an async secondary LLM-judge tier.

## 8. AI Assistance Audit Log (Mandatory)
- **LLM/Tools Used:** Antigravity AI coding assistant.
- **Flawed Logic Diagnosed & Fixed:**
  1. Unbounded `this.latencies = []` in `AuditEngine` initially negated `BoundedDedupeCache` memory guarantees; replaced with fixed-capacity Algorithm R reservoir sampling.
  2. Initial `normalizeTurns` treated unknown speakers (`customer`/`assistant`) inconsistently and fell back to full transcripts on user-only calls; fixed via explicit role normalization and strict agent-turn filtering.
  3. Initial `\b\d{4}...\b` Aadhaar regex matched trailing 12 digits of 16-digit cards; fixed with negative lookbehind/lookahead guards.

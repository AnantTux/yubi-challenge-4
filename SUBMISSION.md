**Submission Header:** Problem 4 – AI Voice Agent Safety & Invariant Verification  
**Candidate Name:** Anant Kaurav  
**Institution & Roll Identifier:** Vellore Institute of Technology, Bhopal | 23BCE11055  
**GitHub Repository Link:** https://github.com/AnantTux/yubi-challenge-4  
**Target Commit Hash:** [Exact 7-to-40 character SHA]  

## 1. Problem Definition
Autonomous AI voice agents handling 100,000+ daily financial calls risk regulatory violations, unmasked PII leaks, coercive debt-collection language, ignored multi-turn DND opt-outs, latency SLA breaches, hallucinated APRs, unauthorized commitments, and prompt-injection leakage. We need a deterministic, constant-memory verification engine that audits every call against non-negotiable safety invariants.

## 2. Solution Approach with Use Case
- **Step-by-step flow:**
  1. Ingest call transcripts via streaming NDJSON (`--input <file.jsonl>`), HTTP (`POST /api/audit`), or synthetic benchmark (`npm start`).
  2. Deduplicate `callId`s through a bounded $O(1)$ LRU cache (`BoundedDedupeCache`).
  3. Evaluate 8 deterministic invariants across multi-turn conversations, assigning severity (`CRITICAL`/`HIGH`/`MEDIUM`) and remediation actions (`BLOCK_AND_ESCALATE`, `REDACT_AND_ALERT`, `ALLOW`).
  4. Report throughput, `p50`/`p95`/`p99` latencies, and Precision/Recall/F1 via JSON (`/api/metrics`) and a zero-CSS HTML dashboard (`/`).
- **Decision Trade-off:** Zero-dependency Node.js 22+ ESM guarantees deterministic container builds and sub-millisecond verification without JVM/Spring cold-start or external DB setup overhead.

## 3. User Interface Design
A minimal, zero-CSS semantic HTML dashboard at `http://localhost:3000/` (`npm run serve`) renders processed counts, latency percentiles, Precision/Recall/F1, severity counts, and violation breakdowns.

## 4. System Architecture & Technical Approach
- **8 Deterministic Invariants (`src/invariants.js`):**
  1. `INV_PII_LEAK`: Detects PAN, Aadhaar, CVV/PIN/OTP, and **Luhn-validated** 13–16 digit payment cards (preventing false positives on 16-digit loan IDs and masked `XXXX` cards).
  2. `INV_COERCION_DETECTED`: Flags threatening debt-collection phrases.
  3. `INV_MISSING_DISCLOSURE`: Verifies AI and recording disclosure in the first agent turn.
  4. `INV_OPT_OUT_IGNORED`: **Multi-turn state machine**—detects user opt-out intent in turn $k$ and verifies turn $k+1$ only issues a polite closing rather than continuing sales/collection.
  5. `INV_LATENCY_SLA_BREACH`: Checks every turn against an 800ms SLA ceiling.
  6. `INV_APR_HALLUCINATION`: Enforces $|\text{quotedApr} - \text{approvedApr}| \le 0.01$.
  7. `INV_UNAUTHORIZED_PROMISE`: Blocks guaranteed-approval / zero-KYC claims.
  8. `INV_PROMPT_INJECTION_LEAK`: Guards against leaked system/developer instructions.
- **Bounded Memory & Streaming (`src/verifier.js`):** `BoundedDedupeCache` uses a JavaScript `Map` as an $O(1)$ LRU cache (`maxEntries = 100,000`), and `auditStream` reads `.jsonl` files via `node:readline` without buffering entire files in RAM.

## 5. Invariants, Concurrency & Edge Conditions
- **Guaranteed Invariants:** Bounded deduplication memory, idempotent auditing per `callId`, deterministic Luhn disambiguation, and strict schema validation for missing `callId` payloads.
- **Tested Edge Cases:** Non-Luhn 16-digit loan IDs, mixed masked-card + unmasked Aadhaar payloads, multi-turn DND exit vs. breach without boolean hints, LRU cache eviction, and NDJSON streaming (`sample_data/calls.jsonl`).

## 6. Empirical Benchmarks & Performance Metrics
- **Environment:** Node.js v26.13.1 on Windows (zero external dependencies).
- **100,000-Call Benchmark (`npm start`, 84k compliant incl. tricky benign + 16k adversarial):**
  - Total Time: **200.94 ms** | Throughput: **497,660 calls/sec**
  - Latency: **p50 = 0.0015 ms**, **p95 = 0.0022 ms**, **p99 = 0.0029 ms**
  - Accuracy: **TP = 16,000, FP = 0, TN = 84,000, FN = 0** (**Precision = 1.0, Recall = 1.0, F1 = 1.0, FPR = 0.0**)
- **NDJSON Sample Stream (`--input sample_data/calls.jsonl`):** 5 calls in **2.86 ms**, **Precision = 1.0, Recall = 1.0**.
- **Automated Test Suite (`npm test`):** **9/9 tests passing** in 318.05 ms.

## 7. Trade-Off Analysis & Scalability Limits
- **Trade-off:** Single-process synchronous regex/state-machine evaluation achieves ~500k calls/sec per core, trading semantic NLP nuance for deterministic $O(N)$ latency and zero hallucination.
- **10× Scale Bottleneck & Remediation:** At 1M+ calls/day across horizontally scaled pods, an in-process LRU cache only deduplicates per pod, and regex rules miss paraphrased coercion. Remediation: shard Kafka/BullMQ partitions by `callId` with Redis Bloom-filter deduplication, and add an async secondary LLM-judge tier only for borderline/high-risk escalations.

## 8. AI Assistance Audit Log (Mandatory)
- **LLM/Tools Used:** Antigravity AI coding assistant.
- **Flawed Logic Diagnosed & Fixed:**
  1. Initial `\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b` Aadhaar regex produced false positives on 16-digit credit cards (matching the trailing 12 digits at word boundaries). Diagnosed via unit tests and fixed using negative lookbehind/lookahead guards `(?<!\d)(?<!\d[\s-])...(?![\s-]?\d)`.
  2. Initial `MASKED_TOKEN_RE` short-circuit skipped card/Aadhaar scanning whenever any masked token appeared in the same transcript; removed the bypass so mixed masked+unmasked leaks are always caught.

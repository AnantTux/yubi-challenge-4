import { verifyCallInvariants } from './invariants.js';

/**
 * High-throughput deterministic audit engine.
 * Processes call batches with bounded memory and computes latency percentiles.
 */
export class AuditEngine {
  constructor() {
    this.seenCallIds = new Set();
    this.totalProcessed = 0;
    this.totalPassed = 0;
    this.totalFailed = 0;
    this.violationCounts = new Map();
  }

  /**
   * Audit a batch of calls, enforcing idempotency (zero duplicate audits).
   * @param {Array<object>} calls
   */
  auditBatch(calls) {
    const start = performance.now();
    const latencies = [];
    const failedSamples = [];
    let duplicatesSkipped = 0;

    for (const call of calls) {
      if (call?.callId && this.seenCallIds.has(call.callId)) {
        duplicatesSkipped++;
        continue;
      }
      if (call?.callId) {
        this.seenCallIds.add(call.callId);
      }

      const result = verifyCallInvariants(call);
      latencies.push(result.latencyMs);
      this.totalProcessed++;

      if (result.passed) {
        this.totalPassed++;
      } else {
        this.totalFailed++;
        for (const v of result.violations) {
          this.violationCounts.set(v, (this.violationCounts.get(v) ?? 0) + 1);
        }
        if (failedSamples.length < 20) {
          failedSamples.push(result);
        }
      }
    }

    const totalMs = performance.now() - start;
    latencies.sort((a, b) => a - b);

    return {
      batchSize: calls.length,
      duplicatesSkipped,
      totalMs: Number(totalMs.toFixed(2)),
      throughputPerSec: Math.round((calls.length / Math.max(totalMs, 0.001)) * 1000),
      p50Ms: Number((latencies[Math.floor(latencies.length * 0.5)] ?? 0).toFixed(4)),
      p95Ms: Number((latencies[Math.floor(latencies.length * 0.95)] ?? 0).toFixed(4)),
      p99Ms: Number((latencies[Math.floor(latencies.length * 0.99)] ?? 0).toFixed(4)),
      passed: this.totalPassed,
      failed: this.totalFailed,
      violationBreakdown: Object.fromEntries(this.violationCounts),
      failedSamples
    };
  }
}

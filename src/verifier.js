import readline from 'node:readline';
import { redactPII, verifyCallInvariants } from './invariants.js';

/**
 * Bounded O(1) LRU deduplication cache preventing unbounded memory growth
 * over multi-day continuous operation (100k+ calls/day).
 */
export class BoundedDedupeCache {
  constructor(maxEntries = 100000) {
    this.maxEntries = Math.max(1, Math.floor(Number(maxEntries) || 100000));
    this.map = new Map();
  }

  has(key) {
    if (!this.map.has(key)) return false;
    this.map.delete(key);
    this.map.set(key, true);
    return true;
  }

  add(key) {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      this.map.delete(oldestKey);
    }
    this.map.set(key, true);
  }

  get size() {
    return this.map.size;
  }
}

/**
 * High-throughput deterministic audit engine.
 * Enforces bounded memory for both deduplication and latency sampling (Algorithm R).
 */
export class AuditEngine {
  constructor(dedupeCapacity = 100000, maxLatencySamples = 100000) {
    this.seenCallIds = new BoundedDedupeCache(dedupeCapacity);
    this.maxLatencySamples = Math.max(100, Math.floor(Number(maxLatencySamples) || 100000));
    this.totalProcessed = 0;
    this.totalPassed = 0;
    this.totalFailed = 0;
    this.duplicatesSkipped = 0;
    this.maxLatencyMs = 0;
    this.violationCounts = new Map();
    this.severityCounts = { CRITICAL: 0, HIGH: 0, MEDIUM: 0 };
    this.confusion = { tp: 0, fp: 0, tn: 0, fn: 0 };
    this.hasGroundTruth = false;
    this.latencies = [];
    this.failedSamples = [];
  }

  recordLatencySample(latencyMs) {
    if (latencyMs > this.maxLatencyMs) {
      this.maxLatencyMs = latencyMs;
    }
    if (this.latencies.length < this.maxLatencySamples) {
      this.latencies.push(latencyMs);
      return;
    }
    // Reservoir sampling (Algorithm R) bounds memory strictly to maxLatencySamples
    const idx = Math.floor(Math.random() * this.totalProcessed);
    if (idx < this.maxLatencySamples) {
      this.latencies[idx] = latencyMs;
    }
  }

  processCall(call) {
    const rawId = call && typeof call === 'object' ? (call.callId ?? call.call_id) : null;
    const callId = typeof rawId === 'string' || typeof rawId === 'number' ? String(rawId).trim() : '';

    if (callId && this.seenCallIds.has(callId)) {
      this.duplicatesSkipped++;
      return null;
    }
    if (callId) {
      this.seenCallIds.add(callId);
    }

    const result = verifyCallInvariants(call);
    this.totalProcessed++;
    this.recordLatencySample(result.latencyMs);

    if (result.passed) {
      this.totalPassed++;
    } else {
      this.totalFailed++;
      this.severityCounts[result.severity] = (this.severityCounts[result.severity] ?? 0) + 1;
      for (const v of result.violations) {
        this.violationCounts.set(v, (this.violationCounts.get(v) ?? 0) + 1);
      }
      if (this.failedSamples.length < 20) {
        const transcriptPreview = call?.transcript
          ? redactPII(call.transcript)
          : Array.isArray(call?.turns)
            ? redactPII(call.turns.map((t) => `${t.speaker ?? t.role ?? 'agent'}: ${t.text ?? t.content ?? ''}`).join(' | '))
            : '';
        this.failedSamples.push({
          ...result,
          redactedPreview: transcriptPreview.slice(0, 220)
        });
      }
    }

    if (typeof call?.expectedViolation === 'boolean') {
      this.hasGroundTruth = true;
      const predictedViolation = !result.passed;
      if (predictedViolation && call.expectedViolation) this.confusion.tp++;
      else if (predictedViolation && !call.expectedViolation) this.confusion.fp++;
      else if (!predictedViolation && !call.expectedViolation) this.confusion.tn++;
      else this.confusion.fn++;
    }

    return result;
  }

  buildSummary(totalMs, inputCount) {
    const sorted = [...this.latencies].sort((a, b) => a - b);
    const pct = (p) => Number((sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0).toFixed(4));

    const summary = {
      batchSize: inputCount,
      processed: this.totalProcessed,
      duplicatesSkipped: this.duplicatesSkipped,
      dedupeCacheSize: this.seenCallIds.size,
      totalMs: Number(totalMs.toFixed(2)),
      throughputPerSec: Math.round((this.totalProcessed / Math.max(totalMs, 0.001)) * 1000),
      p50Ms: sorted.length ? pct(0.5) : 0,
      p95Ms: sorted.length ? pct(0.95) : 0,
      p99Ms: sorted.length ? pct(0.99) : 0,
      maxMs: Number(this.maxLatencyMs.toFixed(4)),
      passed: this.totalPassed,
      failed: this.totalFailed,
      severityBreakdown: this.severityCounts,
      violationBreakdown: Object.fromEntries(this.violationCounts),
      failedSamples: this.failedSamples
    };

    if (this.hasGroundTruth) {
      const { tp, fp, tn, fn } = this.confusion;
      const precision = tp + fp === 0 ? 1 : tp / (tp + fp);
      const recall = tp + fn === 0 ? 1 : tp / (tp + fn);
      const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
      const fpr = fp + tn === 0 ? 0 : fp / (fp + tn);
      summary.classificationMetrics = {
        tp,
        fp,
        tn,
        fn,
        precision: Number(precision.toFixed(4)),
        recall: Number(recall.toFixed(4)),
        f1: Number(f1.toFixed(4)),
        falsePositiveRate: Number(fpr.toFixed(4))
      };
    }

    return summary;
  }

  /**
   * Audit an in-memory array of calls.
   * @param {Array<object>} calls
   */
  auditBatch(calls) {
    const start = performance.now();
    for (const call of calls) {
      this.processCall(call);
    }
    return this.buildSummary(performance.now() - start, calls.length);
  }

  /**
   * Stream and audit an NDJSON/JSONL readable stream with constant parser overhead.
   * @param {import('node:stream').Readable} readable
   */
  async auditStream(readable) {
    const start = performance.now();
    let count = 0;
    const rl = readline.createInterface({ input: readable, crlfDelay: Infinity });
    for await (const line of rl) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      count++;
      try {
        this.processCall(JSON.parse(trimmed));
      } catch {
        this.processCall({ __malformedJson: true });
      }
    }
    return this.buildSummary(performance.now() - start, count);
  }
}

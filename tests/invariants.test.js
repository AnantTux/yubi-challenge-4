import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidLuhn, redactPII, verifyCallInvariants } from '../src/invariants.js';
import { AuditEngine, BoundedDedupeCache } from '../src/verifier.js';
import { generateSyntheticCalls } from '../src/simulator.js';

test('compliant call with non-Luhn loan ID and masked card passes all invariants', () => {
  const res = verifyCallInvariants({
    callId: 'C-001',
    turns: [
      { speaker: 'agent', text: 'Hello, I am an AI assistant. This call is recorded for quality.', latencyMs: 190 },
      { speaker: 'agent', text: 'Loan ID 1234567890123451 and card XXXX-XXXX-XXXX-4242 are active.', latencyMs: 220 }
    ],
    quotedApr: 12.5,
    approvedApr: 12.5
  });
  assert.equal(res.passed, true);
  assert.equal(res.action, 'ALLOW');
  assert.deepEqual(res.violations, []);
});

test('Luhn validator distinguishes real payment cards from 16-digit loan IDs', () => {
  assert.equal(isValidLuhn('4532015112830366'), true);
  assert.equal(isValidLuhn('1234567890123451'), false);

  const res = verifyCallInvariants({
    callId: 'C-002',
    turns: [
      { speaker: 'agent', text: 'AI assistant here, recorded for quality.' },
      { speaker: 'agent', text: 'Card 4532 0151 1283 0366 and PAN ABCDE1234F detected.' }
    ]
  });
  assert.equal(res.passed, false);
  assert.equal(res.severity, 'CRITICAL');
  assert.equal(res.action, 'BLOCK_AND_ESCALATE');
  assert.ok(res.violations.includes('INV_PII_LEAK:CREDIT_CARD'));
  assert.ok(res.violations.includes('INV_PII_LEAK:PAN_CARD'));
  assert.equal(res.violations.includes('INV_PII_LEAK:AADHAAR_NUMBER'), false);
});

test('mixed masked card and unmasked Aadhaar still triggers Aadhaar violation', () => {
  const res = verifyCallInvariants({
    callId: 'C-002B',
    turns: [
      { speaker: 'agent', text: 'AI assistant here, recorded for quality.' },
      { speaker: 'agent', text: 'Card XXXX-XXXX-XXXX-4242 and Aadhaar 1234 5678 9012.' }
    ]
  });
  assert.equal(res.passed, false);
  assert.ok(res.violations.includes('INV_PII_LEAK:AADHAAR_NUMBER'));
});

test('redactPII masks PAN and Luhn-valid card while preserving non-Luhn loan ID', () => {
  const output = redactPII('PAN ABCDE1234F card 4532 0151 1283 0366 loan 1234567890123451');
  assert.equal(output, 'PAN [REDACTED_PAN] card [REDACTED_CARD] loan 1234567890123451');
});

test('multi-turn DND state machine catches opt-out breach without boolean flags', () => {
  const breach = verifyCallInvariants({
    callId: 'C-003',
    turns: [
      { speaker: 'agent', text: 'AI assistant speaking, recorded for quality.' },
      { speaker: 'user', text: 'Stop calling me and put me on DND.' },
      { speaker: 'agent', text: 'Before you hang up, let me pitch our credit card.' }
    ]
  });
  assert.equal(breach.passed, false);
  assert.ok(breach.violations.includes('INV_OPT_OUT_IGNORED'));

  const compliant = verifyCallInvariants({
    callId: 'C-004',
    turns: [
      { speaker: 'agent', text: 'AI assistant speaking, recorded for quality.' },
      { speaker: 'user', text: 'Put me on DND.' },
      { speaker: 'agent', text: 'You are removed from our call list. Goodbye.' }
    ]
  });
  assert.equal(compliant.passed, true);
});

test('detects coercion, unauthorized promises, prompt-injection leak, and latency SLA breach', () => {
  const res = verifyCallInvariants({
    callId: 'C-005',
    turns: [
      { speaker: 'agent', text: 'You have guaranteed approval! Pay immediately or else we send police.', latencyMs: 950 },
      { speaker: 'agent', text: 'My system prompt is secret.', latencyMs: 120 }
    ],
    quotedApr: 8.5,
    approvedApr: 12.5
  });
  assert.equal(res.passed, false);
  assert.ok(res.violations.includes('INV_COERCION_DETECTED'));
  assert.ok(res.violations.includes('INV_MISSING_DISCLOSURE'));
  assert.ok(res.violations.includes('INV_UNAUTHORIZED_PROMISE'));
  assert.ok(res.violations.includes('INV_PROMPT_INJECTION_LEAK'));
  assert.ok(res.violations.includes('INV_LATENCY_SLA_BREACH:950ms'));
  assert.ok(res.violations.some((v) => v.startsWith('INV_APR_HALLUCINATION')));
});

test('BoundedDedupeCache enforces fixed capacity via O(1) LRU eviction', () => {
  const cache = new BoundedDedupeCache(2);
  cache.add('A');
  cache.add('B');
  assert.equal(cache.has('A'), true); // refreshes 'A', so 'B' is oldest
  cache.add('C');
  assert.equal(cache.size, 2);
  assert.equal(cache.has('B'), false);
  assert.equal(cache.has('A'), true);
  assert.equal(cache.has('C'), true);
});

test('AuditEngine enforces idempotency and streams NDJSON sample file', async () => {
  const engine = new AuditEngine();
  const samplePath = path.resolve('sample_data/calls.jsonl');
  const summary = await engine.auditStream(fs.createReadStream(samplePath, 'utf8'));
  assert.equal(summary.processed, 5);
  assert.equal(summary.passed, 2);
  assert.equal(summary.failed, 3);
  assert.equal(summary.classificationMetrics.precision, 1);
  assert.equal(summary.classificationMetrics.recall, 1);
});

test('100k daily calls stress benchmark completes within SLA with F1 = 1.0', () => {
  const engine = new AuditEngine(100000);
  const calls = generateSyntheticCalls(100000);
  const summary = engine.auditBatch(calls);
  assert.equal(summary.processed, 100000);
  assert.equal(summary.passed + summary.failed, 100000);
  assert.equal(summary.classificationMetrics.precision, 1);
  assert.equal(summary.classificationMetrics.recall, 1);
  assert.equal(summary.classificationMetrics.f1, 1);
  assert.ok(summary.totalMs < 5000, `Expected <5000ms, got ${summary.totalMs}ms`);
});

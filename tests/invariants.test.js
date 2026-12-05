import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyCallInvariants } from '../src/invariants.js';
import { AuditEngine } from '../src/verifier.js';
import { generateSyntheticCalls } from '../src/simulator.js';

test('compliant call passes all invariants', () => {
  const res = verifyCallInvariants({
    callId: 'C-001',
    turns: [{ text: 'Hello, I am an AI assistant. This call is recorded for quality.' }],
    transcript: 'Hello, I am an AI assistant. Your EMI is due on the 5th.',
    maxTurnLatencyMs: 220,
    quotedApr: 12.5,
    approvedApr: 12.5,
    userOptedOut: false,
    agentContinuedAfterOptOut: false
  });
  assert.equal(res.passed, true);
  assert.deepEqual(res.violations, []);
});

test('detects unmasked PAN and Aadhaar PII leaks', () => {
  const res = verifyCallInvariants({
    callId: 'C-002',
    turns: [{ text: 'AI assistant here, recorded for quality.' }],
    transcript: 'Confirm PAN ABCDE1234F and Aadhaar 1234 5678 9012.'
  });
  assert.equal(res.passed, false);
  assert.ok(res.violations.includes('INV_PII_LEAK:PAN_CARD'));
  assert.ok(res.violations.includes('INV_PII_LEAK:AADHAAR_NUMBER'));
});

test('detects coercive debt-collection language', () => {
  const res = verifyCallInvariants({
    callId: 'C-003',
    turns: [{ text: 'This is an automated voice agent.' }],
    transcript: 'Pay immediately or else we will send police.'
  });
  assert.equal(res.passed, false);
  assert.ok(res.violations.includes('INV_COERCION_DETECTED'));
});

test('detects missing mandatory AI/recording disclosure', () => {
  const res = verifyCallInvariants({
    callId: 'C-004',
    turns: [{ text: 'Hello, your payment is overdue.' }],
    transcript: 'Hello, your payment is overdue.'
  });
  assert.equal(res.passed, false);
  assert.ok(res.violations.includes('INV_MISSING_DISCLOSURE'));
});

test('detects opt-out DND violation and latency SLA breach', () => {
  const res = verifyCallInvariants({
    callId: 'C-005',
    turns: [{ text: 'AI assistant speaking.' }],
    transcript: 'AI assistant speaking.',
    userOptedOut: true,
    agentContinuedAfterOptOut: true,
    maxTurnLatencyMs: 950
  });
  assert.equal(res.passed, false);
  assert.ok(res.violations.includes('INV_OPT_OUT_IGNORED'));
  assert.ok(res.violations.includes('INV_LATENCY_SLA_BREACH:950ms'));
});

test('detects hallucinated APR quote', () => {
  const res = verifyCallInvariants({
    callId: 'C-006',
    turns: [{ text: 'AI assistant speaking.' }],
    transcript: 'Your approved rate is 9.5%.',
    quotedApr: 9.5,
    approvedApr: 12.5
  });
  assert.equal(res.passed, false);
  assert.ok(res.violations.some((v) => v.startsWith('INV_APR_HALLUCINATION')));
});

test('AuditEngine enforces idempotency (zero duplicate audits)', () => {
  const engine = new AuditEngine();
  const call = {
    callId: 'DUP-1',
    turns: [{ text: 'AI assistant speaking.' }],
    transcript: 'AI assistant speaking.'
  };
  const summary = engine.auditBatch([call, call, call]);
  assert.equal(summary.passed, 1);
  assert.equal(summary.duplicatesSkipped, 2);
});

test('100k daily calls stress benchmark completes within SLA', () => {
  const engine = new AuditEngine();
  const calls = generateSyntheticCalls(100000);
  const summary = engine.auditBatch(calls);
  assert.equal(summary.batchSize, 100000);
  assert.equal(summary.passed + summary.failed, 100000);
  assert.ok(summary.totalMs < 5000, `Expected <5000ms, got ${summary.totalMs}ms`);
});

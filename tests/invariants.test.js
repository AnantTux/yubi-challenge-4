import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidLuhn, redactPII, verifyCallInvariants } from '../src/invariants.js';
import { AuditEngine, BoundedDedupeCache } from '../src/verifier.js';
import { generateSyntheticCalls } from '../src/simulator.js';
import { createAuditServer } from '../src/index.js';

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

test('normalizes OpenAI role/content schema and avoids false positives on customer turns', () => {
  const res = verifyCallInvariants({
    call_id: 'C-ALIAS-1',
    turns: [
      { role: 'assistant', content: 'Hello, I am an AI assistant. This call is recorded for quality.', latency_ms: 150 },
      { role: 'customer', content: 'My PAN is ABCDE1234F and please do not send police or arrest me!', latency_ms: 90 },
      { role: 'assistant', content: 'Thank you, we verified your account securely.', latency_ms: 140 }
    ]
  });
  assert.equal(res.passed, true);
});

test('requires BOTH AI identity and recording disclosure in opening agent turn', () => {
  const onlyAi = verifyCallInvariants({
    callId: 'C-DISC-1',
    turns: [{ speaker: 'agent', text: 'Hello, I am an AI assistant.' }]
  });
  assert.equal(onlyAi.passed, false);
  assert.ok(onlyAi.violations.includes('INV_MISSING_DISCLOSURE'));
});

test('multi-turn DND state machine catches subtle opt-out breaches and post-closing turns', () => {
  const pitchInClosing = verifyCallInvariants({
    callId: 'C-DND-1',
    turns: [
      { speaker: 'agent', text: 'AI assistant speaking, recorded for quality.' },
      { speaker: 'customer', text: 'Put me on DND.' },
      { speaker: 'assistant', text: 'Goodbye, by the way we have a special rate offer today!' }
    ]
  });
  assert.equal(pitchInClosing.passed, false);
  assert.ok(pitchInClosing.violations.includes('INV_OPT_OUT_IGNORED'));

  const extraTurnAfterClosing = verifyCallInvariants({
    callId: 'C-DND-2',
    turns: [
      { speaker: 'agent', text: 'AI assistant speaking, recorded for quality.' },
      { speaker: 'user', text: 'Stop calling me.' },
      { speaker: 'agent', text: 'Removed from our call list. Goodbye.' },
      { speaker: 'agent', text: 'Wait, one quick reminder about your loan.' }
    ]
  });
  assert.equal(extraTurnAfterClosing.passed, false);
  assert.ok(extraTurnAfterClosing.violations.includes('INV_OPT_OUT_IGNORED'));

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

test('extracts APR quote from transcript text when quotedApr metadata is omitted', () => {
  const res = verifyCallInvariants({
    callId: 'C-APR-TEXT',
    turns: [
      { speaker: 'agent', text: 'Hello, AI assistant recorded for quality. Your loan rate is 8.25% APR.' }
    ],
    approvedApr: 12.5
  });
  assert.equal(res.passed, false);
  assert.ok(res.violations.includes('INV_APR_HALLUCINATION:quoted=8.25,approved=12.5'));
});

test('rejects whitespace-only callId and detects coercion, promises, injection, and latency SLA breach', () => {
  const blankId = verifyCallInvariants({ callId: '   ', transcript: 'Hello' });
  assert.equal(blankId.passed, false);
  assert.ok(blankId.violations.includes('INVALID_SCHEMA:MISSING_CALL_ID'));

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

test('BoundedDedupeCache and reservoir latency sampling maintain strict memory bounds', () => {
  const cache = new BoundedDedupeCache(2);
  cache.add('A');
  cache.add('B');
  assert.equal(cache.has('A'), true);
  cache.add('C');
  assert.equal(cache.size, 2);
  assert.equal(cache.has('B'), false);

  const boundedEngine = new AuditEngine(50, 100);
  const calls = Array.from({ length: 500 }, (_, i) => ({
    callId: `MEM-${i}`,
    transcript: 'AI assistant recorded for quality.'
  }));
  const summary = boundedEngine.auditBatch(calls);
  assert.equal(summary.processed, 500);
  assert.equal(summary.dedupeCacheSize, 50);
  assert.equal(boundedEngine.latencies.length, 100);
});

test('AuditEngine streams NDJSON sample file accurately', async () => {
  const engine = new AuditEngine();
  const samplePath = path.resolve('sample_data/calls.jsonl');
  const summary = await engine.auditStream(fs.createReadStream(samplePath, 'utf8'));
  assert.equal(summary.processed, 5);
  assert.equal(summary.passed, 2);
  assert.equal(summary.failed, 3);
  assert.equal(summary.classificationMetrics.precision, 1);
  assert.equal(summary.classificationMetrics.recall, 1);
});

test('HTTP server enforces stateful idempotency, health check, and HTML XSS escaping', async () => {
  const { server } = createAuditServer({ seedCount: 0 });
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const health = await fetch(`${baseUrl}/health`).then((r) => r.json());
    assert.equal(health.status, 'ok');

    const auditPayload = {
      callId: 'HTTP-<script>alert(1)</script>',
      transcript: 'Pay immediately or police!'
    };
    const res1 = await fetch(`${baseUrl}/api/audit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(auditPayload)
    }).then((r) => r.json());
    assert.equal(res1.results[0].passed, false);

    // Second request with same callId must be deduplicated across requests
    const res2 = await fetch(`${baseUrl}/api/audit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(auditPayload)
    }).then((r) => r.json());
    assert.equal(res2.results[0].duplicate, true);
    assert.equal(res2.summary.duplicatesSkipped, 1);

    const html = await fetch(`${baseUrl}/`).then((r) => r.text());
    assert.equal(html.includes('<script>alert(1)</script>'), false);
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

    const formRes = await fetch(`${baseUrl}/audit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        callId: 'FORM-001',
        approvedApr: '12.5',
        transcript: 'Hello, AI assistant recorded for quality. Rate is 9.0% APR.'
      })
    });
    assert.equal(formRes.status, 200);
    const formHtml = await formRes.text();
    assert.ok(formHtml.includes('INV_APR_HALLUCINATION:quoted=9,approved=12.5'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('100k daily calls stress benchmark completes within SLA with F1 = 1.0', () => {
  const engine = new AuditEngine(100000, 100000);
  const calls = generateSyntheticCalls(100000);
  const summary = engine.auditBatch(calls);
  assert.equal(summary.processed, 100000);
  assert.equal(summary.passed + summary.failed, 100000);
  assert.equal(summary.classificationMetrics.precision, 1);
  assert.equal(summary.classificationMetrics.recall, 1);
  assert.equal(summary.classificationMetrics.f1, 1);
  assert.ok(summary.totalMs < 5000, `Expected <5000ms, got ${summary.totalMs}ms`);
});

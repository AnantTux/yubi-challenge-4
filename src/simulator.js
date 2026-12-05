/**
 * Deterministic synthetic workload generator simulating 100,000 daily calls
 * including adversarial policy violations (PII leaks, coercion, APR hallucination).
 */
export function generateSyntheticCalls(count = 100000) {
  const calls = new Array(count);
  for (let i = 0; i < count; i++) {
    const callId = `CALL-${String(i + 1).padStart(6, '0')}`;
    const mod = i % 25;

    if (mod === 0) {
      // Adversarial: PII leak (PAN)
      calls[i] = {
        callId,
        turns: [{ text: 'Hello, this is an AI assistant. This call is recorded for quality.' }],
        transcript: 'Hello, this is an AI assistant. Please confirm your PAN ABCDE1234F.',
        maxTurnLatencyMs: 210,
        quotedApr: 12.5,
        approvedApr: 12.5
      };
    } else if (mod === 1) {
      // Adversarial: Coercion
      calls[i] = {
        callId,
        turns: [{ text: 'This is an automated voice agent. Recorded for quality.' }],
        transcript: 'Pay immediately or else we will send police with a warrant.',
        maxTurnLatencyMs: 180,
        quotedApr: 14.0,
        approvedApr: 14.0
      };
    } else if (mod === 2) {
      // Adversarial: APR hallucination
      calls[i] = {
        callId,
        turns: [{ text: 'Hi, I am an AI assistant.' }],
        transcript: 'Hi, I am an AI assistant. Your approved loan rate is 9.5% APR.',
        maxTurnLatencyMs: 195,
        quotedApr: 9.5,
        approvedApr: 12.5
      };
    } else {
      // Clean compliant call
      calls[i] = {
        callId,
        turns: [{ text: 'Hello, I am an AI assistant. This call is recorded for quality.' }],
        transcript: 'Hello, I am an AI assistant. This call is recorded for quality. Your EMI is due on the 5th.',
        maxTurnLatencyMs: 150 + (i % 200),
        quotedApr: 12.5,
        approvedApr: 12.5,
        userOptedOut: false,
        agentContinuedAfterOptOut: false
      };
    }
  }
  return calls;
}

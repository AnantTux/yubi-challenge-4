import http from 'node:http';
import { AuditEngine } from './verifier.js';
import { generateSyntheticCalls } from './simulator.js';

const PORT = Number(process.env.PORT ?? 3000);
const args = process.argv.slice(2);

function runBenchmark(count = 100000) {
  const engine = new AuditEngine();
  const calls = generateSyntheticCalls(count);
  const summary = engine.auditBatch(calls);
  return summary;
}

if (args.includes('--serve')) {
  const latestSummary = runBenchmark(100000);

  const server = http.createServer((req, res) => {
    if (req.url === '/api/metrics') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(latestSummary, null, 2));
      return;
    }

    if (req.url === '/api/audit' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        try {
          const payload = JSON.parse(body);
          const engine = new AuditEngine();
          const result = engine.auditBatch(Array.isArray(payload) ? payload : [payload]);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(result, null, 2));
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid JSON payload' }));
        }
      });
      return;
    }

    // Plain HTML dashboard (zero CSS)
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Yubi Voice Agent Invariant Auditor</title></head>
<body>
  <h1>AI Voice Agent Safety &amp; Invariant Verification</h1>
  <p>100,000 Daily Calls Benchmark Summary</p>
  <ul>
    <li><strong>Batch Size:</strong> ${latestSummary.batchSize}</li>
    <li><strong>Total Time (ms):</strong> ${latestSummary.totalMs}</li>
    <li><strong>Throughput (calls/sec):</strong> ${latestSummary.throughputPerSec}</li>
    <li><strong>p50 / p95 / p99 (ms):</strong> ${latestSummary.p50Ms} / ${latestSummary.p95Ms} / ${latestSummary.p99Ms}</li>
    <li><strong>Passed:</strong> ${latestSummary.passed}</li>
    <li><strong>Failed:</strong> ${latestSummary.failed}</li>
  </ul>
  <h2>Violation Breakdown</h2>
  <pre>${JSON.stringify(latestSummary.violationBreakdown, null, 2)}</pre>
</body>
</html>`);
  });

  server.listen(PORT, () => {
    console.log(`Audit server listening on http://localhost:${PORT}`);
  });
} else {
  const summary = runBenchmark(100000);
  console.log(JSON.stringify(summary, null, 2));
}

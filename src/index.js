import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { AuditEngine } from './verifier.js';
import { generateSyntheticCalls } from './simulator.js';

const PORT = Number(process.env.PORT ?? 3000);
const args = process.argv.slice(2);

function getArgValue(flag) {
  const idx = args.indexOf(flag);
  return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : null;
}

async function runInputFile(filePath) {
  const resolved = path.resolve(filePath);
  const engine = new AuditEngine();
  if (resolved.endsWith('.jsonl') || resolved.endsWith('.ndjson')) {
    return engine.auditStream(fs.createReadStream(resolved, 'utf8'));
  }
  const raw = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  return engine.auditBatch(Array.isArray(raw) ? raw : [raw]);
}

function runBenchmark(count = 100000) {
  const engine = new AuditEngine();
  const calls = generateSyntheticCalls(count);
  return engine.auditBatch(calls);
}

const inputPath = getArgValue('--input');

if (inputPath) {
  const summary = await runInputFile(inputPath);
  console.log(JSON.stringify(summary, null, 2));
} else if (args.includes('--serve')) {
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
    const cm = latestSummary.classificationMetrics ?? {};
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Yubi Voice Agent Invariant Auditor</title></head>
<body>
  <h1>AI Voice Agent Safety &amp; Invariant Verification</h1>
  <p>100,000 Daily Calls Benchmark Summary</p>
  <ul>
    <li><strong>Processed Calls:</strong> ${latestSummary.processed}</li>
    <li><strong>Total Time (ms):</strong> ${latestSummary.totalMs}</li>
    <li><strong>Throughput (calls/sec):</strong> ${latestSummary.throughputPerSec}</li>
    <li><strong>p50 / p95 / p99 (ms):</strong> ${latestSummary.p50Ms} / ${latestSummary.p95Ms} / ${latestSummary.p99Ms}</li>
    <li><strong>Passed / Failed:</strong> ${latestSummary.passed} / ${latestSummary.failed}</li>
    <li><strong>Precision / Recall / F1:</strong> ${cm.precision ?? 'N/A'} / ${cm.recall ?? 'N/A'} / ${cm.f1 ?? 'N/A'}</li>
  </ul>
  <h2>Severity Breakdown</h2>
  <pre>${JSON.stringify(latestSummary.severityBreakdown, null, 2)}</pre>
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

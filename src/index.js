import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { AuditEngine } from './verifier.js';
import { generateSyntheticCalls } from './simulator.js';

const PORT = Number(process.env.PORT ?? 3000);
const MAX_BODY_BYTES = 5 * 1024 * 1024;
const args = process.argv.slice(2);

function getArgValue(flag) {
  const idx = args.indexOf(flag);
  return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : null;
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function readRequestBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('Payload Too Large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export async function runInputFile(filePath) {
  const resolved = path.resolve(filePath);
  const engine = new AuditEngine();
  if (resolved.endsWith('.jsonl') || resolved.endsWith('.ndjson')) {
    return engine.auditStream(fs.createReadStream(resolved, 'utf8'));
  }
  const raw = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  return engine.auditBatch(Array.isArray(raw) ? raw : [raw]);
}

export function runBenchmark(count = 100000) {
  const engine = new AuditEngine();
  const calls = generateSyntheticCalls(count);
  return engine.auditBatch(calls);
}

function renderHtmlPage(summary, lastAudit = null, formError = null) {
  const cm = summary.classificationMetrics ?? {};
  const rows = (summary.failedSamples ?? [])
    .slice(0, 15)
    .map(
      (s) => `          <tr>
            <th scope="row">${escapeHtml(s.callId)}</th>
            <td>${escapeHtml(s.severity)}</td>
            <td>${escapeHtml(s.action)}</td>
            <td><code>${escapeHtml((s.violations ?? []).join(', '))}</code></td>
            <td>${escapeHtml(s.redactedPreview ?? '')}</td>
          </tr>`
    )
    .join('\n');

  const lastAuditSection = lastAudit
    ? `<section aria-labelledby="last-audit-heading">
      <h2 id="last-audit-heading">Latest Submitted Audit Result</h2>
      ${
        lastAudit.duplicate
          ? `<p role="status"><strong>Duplicate Call Skipped:</strong> <code>${escapeHtml(lastAudit.callId)}</code> was already audited.</p>`
          : `<ul>
        <li><strong>Call ID:</strong> <code>${escapeHtml(lastAudit.callId)}</code></li>
        <li><strong>Status:</strong> ${lastAudit.passed ? 'PASS' : 'FAIL'}</li>
        <li><strong>Severity:</strong> ${escapeHtml(lastAudit.severity)}</li>
        <li><strong>Action:</strong> ${escapeHtml(lastAudit.action)}</li>
        <li><strong>Violations:</strong> <code>${escapeHtml((lastAudit.violations ?? []).join(', ') || 'None')}</code></li>
      </ul>`
      }
    </section>`
    : '';

  const errorBanner = formError
    ? `<p role="alert"><strong>Submission Error:</strong> ${escapeHtml(formError)}</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Yubi Voice Agent Safety &amp; Invariant Verifier</title>
</head>
<body>
  <header>
    <h1>AI Voice Agent Safety &amp; Invariant Verification</h1>
    <p>Deterministic audit engine metrics and live transcript inspection.</p>
  </header>
  <main>
    <section aria-labelledby="metrics-heading">
      <h2 id="metrics-heading">Cumulative Audit Metrics</h2>
      <ul>
        <li><strong>Processed Calls:</strong> ${escapeHtml(summary.processed)}</li>
        <li><strong>Duplicates Skipped:</strong> ${escapeHtml(summary.duplicatesSkipped)}</li>
        <li><strong>Passed / Failed:</strong> ${escapeHtml(summary.passed)} / ${escapeHtml(summary.failed)}</li>
        <li><strong>Throughput (calls/sec):</strong> ${escapeHtml(summary.throughputPerSec)}</li>
        <li><strong>Latency p50 / p95 / p99 / max (ms):</strong> ${escapeHtml(summary.p50Ms)} / ${escapeHtml(summary.p95Ms)} / ${escapeHtml(summary.p99Ms)} / ${escapeHtml(summary.maxMs)}</li>
        <li><strong>Precision / Recall / F1:</strong> ${escapeHtml(cm.precision ?? 'N/A')} / ${escapeHtml(cm.recall ?? 'N/A')} / ${escapeHtml(cm.f1 ?? 'N/A')}</li>
      </ul>
      <details>
        <summary>Severity &amp; Violation Breakdown (JSON)</summary>
        <pre role="region" aria-label="Violation breakdown JSON" tabindex="0"><code>${escapeHtml(JSON.stringify({ severityBreakdown: summary.severityBreakdown, violationBreakdown: summary.violationBreakdown }, null, 2))}</code></pre>
      </details>
    </section>

    <section aria-labelledby="audit-form-heading">
      <h2 id="audit-form-heading">Audit a Voice Call Transcript</h2>
      ${errorBanner}
      ${lastAuditSection}
      <form action="/audit" method="POST" aria-labelledby="audit-form-heading">
        <fieldset>
          <legend>Call Metadata &amp; Transcript</legend>
          <p>
            <label for="callId">Call ID (required):</label><br>
            <input type="text" id="callId" name="callId" required autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="next" aria-describedby="callId-help">
            <br><small id="callId-help">Unique call identifier used for idempotent deduplication.</small>
          </p>
          <p>
            <label for="approvedApr">Approved APR % (optional):</label><br>
            <input type="text" id="approvedApr" name="approvedApr" inputmode="decimal" enterkeyhint="next" aria-describedby="apr-help">
            <br><small id="apr-help">Numeric APR ceiling, e.g. 12.5.</small>
          </p>
          <p>
            <label for="transcript">Agent Transcript or JSON Turns Array (required):</label><br>
            <textarea id="transcript" name="transcript" rows="6" cols="70" required aria-describedby="transcript-help"></textarea>
            <br><small id="transcript-help">Enter plain agent transcript text or a JSON array like [{"speaker":"agent","text":"..."}].</small>
          </p>
          <button type="submit">Audit Call</button>
        </fieldset>
      </form>
    </section>

    <section aria-labelledby="recent-failures-caption">
      <h2>Recent Violation Samples (PII Redacted)</h2>
      <div tabindex="0" role="region" aria-labelledby="recent-failures-caption">
        <table>
          <caption id="recent-failures-caption">Top recorded policy and invariant breaches</caption>
          <thead>
            <tr>
              <th scope="col">Call ID</th>
              <th scope="col">Severity</th>
              <th scope="col">Action</th>
              <th scope="col">Violations</th>
              <th scope="col">Redacted Preview</th>
            </tr>
          </thead>
          <tbody>
${rows || '          <tr><td colspan="5">No violations recorded yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>
  </main>
  <footer>
    <p>API Endpoints: <code>GET /health</code>, <code>GET /api/metrics</code>, <code>POST /api/audit</code></p>
  </footer>
</body>
</html>`;
}

export function createAuditServer({ seedCount = 100000 } = {}) {
  const engine = new AuditEngine();
  const startTime = performance.now();
  let lastTotalMs = 0;

  if (seedCount > 0) {
    const seedStart = performance.now();
    engine.auditBatch(generateSyntheticCalls(seedCount));
    lastTotalMs = performance.now() - seedStart;
  }

  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url ?? '/').split('?')[0];

    if (urlPath === '/health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        status: 'ok',
        uptimeSec: Number(((performance.now() - startTime) / 1000).toFixed(2)),
        processed: engine.totalProcessed
      }));
      return;
    }

    if (urlPath === '/api/metrics' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(engine.buildSummary(lastTotalMs, engine.totalProcessed), null, 2));
      return;
    }

    if (urlPath === '/api/audit' && req.method === 'POST') {
      try {
        const body = await readRequestBody(req);
        const payload = JSON.parse(body);
        const items = Array.isArray(payload) ? payload : [payload];
        const reqStart = performance.now();
        const results = items.map((item) => {
          const result = engine.processCall(item);
          return result ?? {
            callId: item?.callId ?? item?.call_id ?? 'UNKNOWN',
            duplicate: true,
            action: 'SKIP_DUPLICATE'
          };
        });
        lastTotalMs += performance.now() - reqStart;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          results,
          summary: engine.buildSummary(lastTotalMs, engine.totalProcessed)
        }, null, 2));
      } catch (err) {
        const status = err?.statusCode === 413 ? 413 : 400;
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: status === 413 ? 'Payload Too Large' : 'Invalid JSON payload' }));
      }
      return;
    }

    if (urlPath === '/audit' && req.method === 'POST') {
      try {
        const rawBody = await readRequestBody(req);
        const params = new URLSearchParams(rawBody);
        const callId = (params.get('callId') ?? '').trim();
        const transcriptRaw = (params.get('transcript') ?? '').trim();
        const aprRaw = (params.get('approvedApr') ?? '').trim();

        if (!callId || !transcriptRaw) {
          const html = renderHtmlPage(
            engine.buildSummary(lastTotalMs, engine.totalProcessed),
            null,
            'Call ID and Transcript are required.'
          );
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(html);
          return;
        }

        let callObj = { callId };
        if (transcriptRaw.startsWith('[')) {
          callObj.turns = JSON.parse(transcriptRaw);
        } else {
          callObj.transcript = transcriptRaw;
        }
        if (aprRaw !== '') {
          const parsedApr = Number(aprRaw);
          if (Number.isFinite(parsedApr)) callObj.approvedApr = parsedApr;
        }

        const reqStart = performance.now();
        const result = engine.processCall(callObj) ?? { callId, duplicate: true };
        lastTotalMs += performance.now() - reqStart;

        const html = renderHtmlPage(
          engine.buildSummary(lastTotalMs, engine.totalProcessed),
          result,
          null
        );
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
      } catch (err) {
        const status = err?.statusCode === 413 ? 413 : 400;
        const html = renderHtmlPage(
          engine.buildSummary(lastTotalMs, engine.totalProcessed),
          null,
          status === 413 ? 'Payload exceeded 5 MB limit.' : 'Malformed JSON turns array.'
        );
        res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
      }
      return;
    }

    if (urlPath === '/' && req.method === 'GET') {
      const html = renderHtmlPage(engine.buildSummary(lastTotalMs, engine.totalProcessed));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not Found' }));
  });

  return { server, engine };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const inputPath = getArgValue('--input');

  if (inputPath) {
    const summary = await runInputFile(inputPath);
    console.log(JSON.stringify(summary, null, 2));
  } else if (args.includes('--serve')) {
    const { server } = createAuditServer({ seedCount: 100000 });
    server.listen(PORT, () => {
      console.log(`Audit server listening on http://localhost:${PORT}`);
    });
    const shutdown = () => server.close(() => process.exit(0));
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } else if (args.includes('--benchmark')) {
    const summary = runBenchmark(100000);
    console.log(JSON.stringify(summary, null, 2));
  } else {
    const sampleSummary = await runInputFile('sample_data/calls.jsonl');
    const benchmarkSummary = runBenchmark(100000);
    console.log(JSON.stringify({ sampleEvaluation: sampleSummary, stressBenchmark100k: benchmarkSummary }, null, 2));
  }
}

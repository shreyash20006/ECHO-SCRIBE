import http from 'node:http';
import { performance } from 'node:perf_hooks';

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
}

const BASE_URL = getArg('--url', 'http://127.0.0.1:4173');
const REQUESTS_PER_VU = Number(getArg('--iters', '3'));
const WAVES = (getArg('--waves', '50,100,250,500,1000'))
  .split(',')
  .map(v => Number(v.trim()))
  .filter(n => Number.isFinite(n) && n > 0);
const ROUTES = ['/', '/how-it-works', '/pricing', '/about', '/login'];

const agent = new http.Agent({
  keepAlive: true,
  maxSockets: 1024,
  maxFreeSockets: 256,
});

function hitRoute(targetUrl) {
  const started = performance.now();
  return new Promise(resolve => {
    const req = http.get(targetUrl, { agent, timeout: 15000 }, res => {
      res.on('data', () => {});
      res.on('end', () => {
        const ms = performance.now() - started;
        resolve({
          ok: res.statusCode !== undefined && res.statusCode < 400,
          status: res.statusCode || 0,
          error: res.statusCode && res.statusCode >= 400 ? `HTTP_${res.statusCode}` : null,
          ms,
        });
      });
    });
    req.on('timeout', () => {
      req.destroy(new Error('TIMEOUT'));
    });
    req.on('error', err => {
      const ms = performance.now() - started;
      resolve({ ok: false, status: 0, error: err.code || err.message || 'SOCKET_ERR', ms });
    });
  });
}

async function waitUntilReady(url, maxWaitMs = 15000) {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    const probe = await hitRoute(url);
    if (probe.ok) return true;
    await new Promise(r => setTimeout(r, 250));
  }
  return false;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

async function runWave(concurrency) {
  const waveStart = performance.now();
  const results = [];

  await Promise.all(
    Array.from({ length: concurrency }, async (_, vuIndex) => {
      for (let i = 0; i < REQUESTS_PER_VU; i += 1) {
        const route = ROUTES[(vuIndex + i) % ROUTES.length];
        const res = await hitRoute(`${BASE_URL}${route}`);
        results.push(res);
      }
    }),
  );

  const wallMs = performance.now() - waveStart;
  const latencies = results.map(r => r.ms).sort((a, b) => a - b);
  const okCount = results.filter(r => r.ok).length;
  const errCount = results.length - okCount;
  const errorCounts = {};
  for (const r of results) {
    if (!r.ok && r.error) {
      errorCounts[r.error] = (errorCounts[r.error] || 0) + 1;
    }
  }
  const avgMs = latencies.reduce((a, b) => a + b, 0) / (latencies.length || 1);
  const rps = (results.length / (wallMs / 1000)).toFixed(1);
  const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));

  return {
    concurrency,
    totalRequests: results.length,
    okCount,
    errCount,
    errorRatePct: Number(((errCount / results.length) * 100).toFixed(2)),
    errorCounts,
    wallMs: Math.round(wallMs),
    rps: Number(rps),
    avgMs: Number(avgMs.toFixed(1)),
    p50Ms: Number(percentile(latencies, 50).toFixed(1)),
    p95Ms: Number(percentile(latencies, 95).toFixed(1)),
    p99Ms: Number(percentile(latencies, 99).toFixed(1)),
    maxMs: Number((latencies[latencies.length - 1] || 0).toFixed(1)),
    runnerRssMb: memMb,
  };
}

async function main() {
  console.log('ECHO SCRIBE Controlled Load Harness');
  console.log(`Target: ${BASE_URL} | Routes: ${ROUTES.join(', ')} | Iterations/VU: ${REQUESTS_PER_VU}`);
  console.log('Mode: Read-only static/SPA asset stress (zero fake orders, charges, or notifications)');

  const ready = await waitUntilReady(`${BASE_URL}/`);
  if (!ready) {
    console.error(`Target server ${BASE_URL} did not become ready within 15s.`);
    process.exitCode = 1;
    return;
  }
  console.log('---');

  const summary = [];
  for (const concurrency of WAVES) {
    const metrics = await runWave(concurrency);
    summary.push(metrics);
    const errDetail = metrics.errCount ? ` | Reasons=${JSON.stringify(metrics.errorCounts)}` : '';
    console.log(
      `VUs=${String(metrics.concurrency).padStart(4)} | Reqs=${String(metrics.totalRequests).padStart(4)} | OK=${metrics.okCount} | Err=${metrics.errCount} (${metrics.errorRatePct}%) | RPS=${metrics.rps} | Avg=${metrics.avgMs}ms | P50=${metrics.p50Ms}ms | P95=${metrics.p95Ms}ms | P99=${metrics.p99Ms}ms | Max=${metrics.maxMs}ms | RSS=${metrics.runnerRssMb}MB${errDetail}`,
    );
  }

  agent.destroy();

  const totalErrors = summary.reduce((sum, item) => sum + item.errCount, 0);
  if (totalErrors > 0) {
    console.error(`Load test completed with ${totalErrors} HTTP/socket error(s).`);
    process.exitCode = 1;
  } else {
    console.log('Load test completed cleanly with 0 errors across all concurrency waves.');
  }
}

await main();

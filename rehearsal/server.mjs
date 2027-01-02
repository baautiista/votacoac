#!/usr/bin/env node
// Private rehearsal server: runs the production Worker bundle (dist/server/index.js) on Node
// against an isolated SQLite copy of the D1 schema. It never talks to the public site.
//   node rehearsal/server.mjs [--port 8787] [--db rehearsal/.data/ensayo.sqlite] [--worker dist/server/index.js]
import http from 'node:http';
import cluster from 'node:cluster';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { openD1, applyMigrations, stats, resetStats, topStatements } from './lib/d1.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : process.env['REHEARSAL_' + name.toUpperCase()] || fallback; };
const port = Number(arg('port', 8787));
const dbFile = path.resolve(arg('db', path.join(root, 'rehearsal/.data/ensayo.sqlite')));
const workerFile = path.resolve(arg('worker', path.join(root, 'dist/server/index.js')));
if (!dbFile.includes(`${path.sep}rehearsal${path.sep}`) && dbFile !== ':memory:') { console.error('La base de ensayo debe estar dentro de rehearsal/.'); process.exit(1); }

const workers = Number(arg('workers', 1)); // >1 models several Worker isolates sharing one database
if (workers > 1 && cluster.isPrimary) {
  { const db = openD1(dbFile); const applied = applyMigrations(db.sqlite, path.join(root, 'drizzle')); db.sqlite.close(); console.log('migraciones nuevas:', applied.join(', ') || 'ninguna'); }
  const latest = new Map(); let resetAt = Date.now();
  for (let i = 0; i < workers; i++) cluster.fork({ REHEARSAL_WORKER_PORT: String(port) }).on('message', m => latest.set(m.pid, m.stats));
  const merge = () => { const list = [...latest.values()]; const elapsed = (Date.now() - resetAt) / 1000; const sum = k => list.reduce((a, s) => a + (k(s) || 0), 0); const byStatus = {}; for (const s of list) for (const [k, v] of Object.entries(s.byStatus)) byStatus[k] = (byStatus[k] || 0) + v; const routes = {}; for (const s of list) for (const [k, v] of Object.entries(s.routes)) { const r = routes[k] ||= { count: 0, totalMs: 0, maxMs: 0 }; r.count += v.count; r.totalMs += v.avgMs * v.count; r.maxMs = Math.max(r.maxMs, v.maxMs); } for (const r of Object.values(routes)) { r.avgMs = +(r.totalMs / r.count).toFixed(2); delete r.totalMs; } const top = new Map(); for (const s of list) for (const t of s.db.top) { const e = top.get(t.sql) || { sql: t.sql, count: 0, totalMs: 0 }; e.count += t.count; e.totalMs += t.totalMs; top.set(t.sql, e); } return { workers, elapsedSeconds: elapsed, requests: sum(s => s.requests), byStatus, routes, db: { queries: sum(s => s.db.queries), errors: sum(s => s.db.errors), busyMs: sum(s => s.db.busyMs), utilisation: +(sum(s => s.db.busyMs) / 1000 / elapsed).toFixed(3), queriesPerSecond: +(sum(s => s.db.queries) / elapsed).toFixed(1), top: [...top.values()].sort((a, b) => b.totalMs - a.totalMs).slice(0, 12) }, eventLoop: { p99ms: Math.max(...list.map(s => s.eventLoop.p99ms)), maxMs: Math.max(...list.map(s => s.eventLoop.maxMs)) }, memoryMB: sum(s => s.memoryMB) }; };
  http.createServer((req, res) => { if (req.url.startsWith('/__rehearsal/reset')) { for (const w of Object.values(cluster.workers)) w.send('reset'); latest.clear(); resetAt = Date.now(); res.end('{}'); return; } setTimeout(() => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(merge())); }, 1200); }).listen(port + 1);
  console.log(`VotaCOAC ensayo en http://localhost:${port} con ${workers} procesos · estadísticas en http://localhost:${port + 1}`);
} else {
const DB = openD1(dbFile);
const applied = cluster.isWorker ? [] : applyMigrations(DB.sqlite, path.join(root, 'drizzle'));
const app = (await import(pathToFileURL(workerFile).href)).default;
const env = { DB, ADMIN_EMAIL: 'admin@ensayo.votacoac.test', BOOTSTRAP_OWNER_EMAIL: 'admin@ensayo.votacoac.test', REHEARSAL: '1' };

const loop = monitorEventLoopDelay({ resolution: 10 }); loop.enable();
const traffic = { requests: 0, byStatus: {}, byRoute: new Map(), startedAt: Date.now() };
const route = p => p.replace(/\/[0-9a-f-]{20,}/g, '/:id').replace(/\/(_next|art)\/.*/, '/$1/*');

function readBody(req) { return new Promise((resolve, reject) => { const chunks = []; let size = 0; req.on('data', c => { size += c.length; if (size > 2e6) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); }); req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject); }); }

const server = http.createServer(async (req, res) => {
  const started = performance.now();
  const url = new URL(req.url, `http://${req.headers.host || 'localhost:' + port}`);
  try {
    if (url.pathname.startsWith('/__rehearsal/')) {
      if (url.pathname === '/__rehearsal/reset') reset();
      const body = snapshot();
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); return;
    }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (v !== undefined && k !== 'cf-connecting-ip') headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    // Simulated client address: load generators send X-Rehearsal-IP to model shared wifi / mobile carrier NAT.
    headers.set('cf-connecting-ip', req.headers['x-rehearsal-ip'] || req.socket.remoteAddress || '127.0.0.1');
    const method = req.method || 'GET';
    const body = ['GET', 'HEAD'].includes(method) ? undefined : await readBody(req);
    const response = await app.fetch(new Request(url, { method, headers, body }), env, { waitUntil() {}, passThroughOnException() {} });
    const out = Buffer.from(await response.arrayBuffer());
    const outHeaders = {}; response.headers.forEach((v, k) => { if (k !== 'set-cookie') outHeaders[k] = v; });
    const cookies = response.headers.getSetCookie?.() || []; if (cookies.length) outHeaders['set-cookie'] = cookies;
    res.writeHead(response.status, outHeaders); res.end(out);
    traffic.byStatus[response.status] = (traffic.byStatus[response.status] || 0) + 1;
  } catch (error) {
    console.error('rehearsal adapter error', error); res.writeHead(500); res.end('adapter error');
    traffic.byStatus.adapter = (traffic.byStatus.adapter || 0) + 1;
  } finally {
    traffic.requests++; const key = `${req.method} ${route(url.pathname)}`; const ms = performance.now() - started;
    const r = traffic.byRoute.get(key) || { count: 0, ms: 0, max: 0 }; r.count++; r.ms += ms; r.max = Math.max(r.max, ms); traffic.byRoute.set(key, r);
  }
});
function snapshot() { const elapsed = (Date.now() - traffic.startedAt) / 1000; return { elapsedSeconds: elapsed, requests: traffic.requests, byStatus: traffic.byStatus, routes: Object.fromEntries([...traffic.byRoute].map(([k, v]) => [k, { count: v.count, avgMs: +(v.ms / v.count).toFixed(2), maxMs: +v.max.toFixed(1) }])), db: { queries: stats.queries, batches: stats.batches, errors: stats.errors, busyMs: Math.round(stats.dbMs), utilisation: +(stats.dbMs / 1000 / Math.max(elapsed, 0.001)).toFixed(3), queriesPerSecond: +(stats.queries / Math.max(elapsed, 0.001)).toFixed(1), top: topStatements() }, eventLoop: { p50ms: +(loop.percentile(50) / 1e6).toFixed(1), p99ms: +(loop.percentile(99) / 1e6).toFixed(1), maxMs: +(loop.max / 1e6).toFixed(1) }, memoryMB: Math.round(process.memoryUsage().rss / 1048576), migrations: applied }; }
function reset() { resetStats(); loop.reset(); traffic.requests = 0; traffic.byStatus = {}; traffic.byRoute.clear(); traffic.startedAt = Date.now(); }
if (cluster.isWorker) { process.on('message', m => { if (m === 'reset') reset(); }); setInterval(() => process.send({ pid: process.pid, stats: snapshot() }), 1000).unref(); }
server.keepAliveTimeout = 65000;
if (!cluster.isWorker) server.listen(port, () => console.log(`VotaCOAC ensayo en http://localhost:${port} · base ${path.relative(root, dbFile)} · migraciones nuevas: ${applied.join(', ') || 'ninguna'}`));
if (cluster.isWorker) server.listen(port);
}

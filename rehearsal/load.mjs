#!/usr/bin/env node
// Progressive load test for the PRIVATE rehearsal server only. It refuses any host other than
// localhost / 127.0.0.1 so it can never hit the public site by mistake.
//   node rehearsal/load.mjs --target http://localhost:8787 --stages 100,500,1000,2500,5000,10000 --hold 90
// Each virtual fan behaves like the web app: opens the page, loads /api/state, refreshes it every
// 30 s, and during a "vote burst" votes Apto/No apto (and some also as jurado) on the open
// performance, with double taps and network retries. Afterwards it checks that the database holds
// exactly one vote per fan, performance and type, and that no accepted vote was lost.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const target = new URL(arg('target', 'http://localhost:8787'));
if (!['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)) { console.error('Las pruebas de carga solo se ejecutan contra el servidor privado de ensayo (localhost).'); process.exit(1); }
const stages = arg('stages', '100,500,1000,2500,5000,10000').split(',').map(Number);
const holdSeconds = Number(arg('hold', 90));
const pollSeconds = Number(arg('poll', 30));            // full /api/state refresh
const livePoll = Number(arg('live-poll', 0));             // /api/live refresh (0 = old client without live view)
const liveMode = process.argv.includes('--live');         // drive the live-control API (start contest, put each group on stage)
const aptoShare = Number(arg('apto-share', 0.6));        // share of connected fans who vote Apto/No apto in the burst
const juryShare = Number(arg('jury-share', 0.15));       // share who also send a full jury score
const anonShare = Number(arg('anon-share', 0.3));        // share browsing without an account
const burstSeconds = Number(arg('burst', 60));
const ipsPerHousehold = Number(arg('fans-per-ip', 4));   // fans sharing one public IP (wifi, peñas, carrier NAT)
const dbFile = path.resolve(arg('db', path.join(root, 'rehearsal/.data/ensayo.sqlite')));
const fans = JSON.parse(readFileSync(path.join(path.dirname(dbFile), 'fans.json'), 'utf8')).fans;
const out = arg('out', path.join(root, 'rehearsal/results'));

const details = cat => ({ presentation: 7 + Math.random() * 3 | 0, pasodobles1: 5 + Math.random() * 5 | 0, pasodobles2: 5 + Math.random() * 5 | 0, cuples1: 4 + Math.random() * 6 | 0, cuples2: 4 + Math.random() * 6 | 0, estribillos1: 6, estribillos2: 7, popurri: 5 + Math.random() * 5 | 0, tipo: 6, impresionGeneral: 3, groupType: cat });

class Metrics {
  constructor() { this.routes = new Map(); this.status = {}; this.errors = 0; this.started = performance.now(); }
  record(route, ms, status) { const r = this.routes.get(route) || []; r.push(ms); this.routes.set(route, r); this.status[status] = (this.status[status] || 0) + 1; }
  summary() {
    const pct = (a, p) => a.length ? +a[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(1) : null;
    const elapsed = (performance.now() - this.started) / 1000; const routes = {};
    for (const [k, v] of this.routes) { v.sort((a, b) => a - b); routes[k] = { count: v.length, perSecond: +(v.length / elapsed).toFixed(1), p50: pct(v, 0.5), p95: pct(v, 0.95), p99: pct(v, 0.99), max: +v[v.length - 1].toFixed(1) }; }
    return { elapsedSeconds: +elapsed.toFixed(1), status: this.status, networkErrors: this.errors, routes };
  }
}

async function call(m, route, url, { method = 'GET', cookie, body, ip } = {}) {
  const headers = { 'x-rehearsal-ip': ip || '10.0.0.1' };
  if (cookie) headers.cookie = cookie;
  if (method !== 'GET') Object.assign(headers, { origin: target.origin, 'content-type': 'application/json', 'x-requested-with': 'VotaCOAC' });
  const t = performance.now();
  try {
    const res = await fetch(new URL(url, target), { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    const text = await res.text(); m.record(route, performance.now() - t, res.status);
    let data = null; try { data = JSON.parse(text); } catch {}
    return { status: res.status, data };
  } catch (error) { m.errors++; m.record(route, performance.now() - t, 'network'); return { status: 0, error }; }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const statsBase = new URL(arg('stats', target.href));
const stats = async (reset) => (await fetch(new URL(reset ? '/__rehearsal/reset' : '/__rehearsal/stats', statsBase))).json();

async function stage(vus, performance) {
  const m = new Metrics(); await stats(true);
  const accepted = new Map(); let stop = false; const startedAt = Date.now();
  const burstAt = startedAt + Math.min(20, holdSeconds / 3) * 1000;
  const fan = async (i) => {
    const anon = i % Math.round(1 / Math.max(anonShare, 0.01)) === 0 && anonShare > 0;
    const who = fans[i % fans.length]; const cookie = anon ? undefined : who.cookie; const ip = `10.${(i / ipsPerHousehold / 250) | 0}.${((i / ipsPerHousehold) | 0) % 250}.1`;
    await sleep(Math.random() * Math.min(15000, holdSeconds * 200));      // arrivals spread over the first seconds
    await call(m, 'GET /', '/', { ip });
    await call(m, 'GET /api/state', '/api/state', { cookie, ip });
    let nextPoll = Date.now() + pollSeconds * 1000 * Math.random(); let nextLive = Date.now() + livePoll * 1000 * Math.random();
    const willVote = !anon && Math.random() < aptoShare; const willJury = willVote && Math.random() < juryShare / aptoShare;
    const voteAt = burstAt + Math.random() * burstSeconds * 1000; let voted = !willVote, juried = !willJury;
    while (!stop) {
      const now = Date.now();
      if (!voted && now >= voteAt) {
        voted = true; const body = { performanceId: performance.id, type: 'apto', score: Math.random() < 0.8 ? 1 : 0 };
        // 10 % double-tap the button; network failures are retried once, like an impatient fan.
        const taps = Math.random() < 0.1 ? 2 : 1;
        const results = await Promise.all(Array.from({ length: taps }, () => call(m, 'POST /api/votes apto', '/api/votes', { method: 'POST', cookie, body, ip })));
        if (results.every(r => r.status === 0)) results.push(await call(m, 'POST /api/votes apto', '/api/votes', { method: 'POST', cookie, body, ip }));
        for (const r of results) if (r.status === 201 || r.status === 200) accepted.set(`${who.id}|apto`, (accepted.get(`${who.id}|apto`) || 0) + 1);
        await call(m, 'GET /api/state', '/api/state', { cookie, ip });       // the app refreshes after voting
      } else if (!juried && voted && now >= voteAt + 20000) {
        juried = true; const r = await call(m, 'POST /api/votes advanced', '/api/votes', { method: 'POST', cookie, body: { performanceId: performance.id, type: 'advanced', details: details(performance.category) }, ip });
        if (r.status === 201 || r.status === 200) accepted.set(`${who.id}|advanced`, (accepted.get(`${who.id}|advanced`) || 0) + 1);
      } else if (now >= nextPoll) { nextPoll = now + pollSeconds * 1000; await call(m, 'GET /api/state', '/api/state', { cookie, ip }); }
      else if (livePoll && now >= nextLive) { nextLive = now + livePoll * 1000; await call(m, 'GET /api/live', '/api/live', { ip }); }
      await sleep(250 + Math.random() * 250);
    }
  };
  const runners = Array.from({ length: vus }, (_, i) => fan(i));
  await sleep(holdSeconds * 1000); stop = true; await Promise.all(runners);
  const server = await stats(false);
  return { vus, client: m.summary(), server, accepted };
}

function integrity(performanceId, accepted) {
  const db = new DatabaseSync(dbFile, { readOnly: true });
  const dup = db.prepare('SELECT COUNT(*) c FROM (SELECT user_id,voting_type,COUNT(*) n FROM votes WHERE performance_id=? GROUP BY user_id,voting_type HAVING n>1)').get(performanceId).c;
  const stored = db.prepare("SELECT user_id,CASE voting_type WHEN 'Apto/No Apto' THEN 'apto' WHEN 'Avanzado' THEN 'advanced' ELSE voting_type END t FROM votes WHERE performance_id=?").all(performanceId);
  db.close();
  const storedKeys = new Set(stored.map(r => `${r.user_id}|${r.t}`));
  const lost = [...accepted.keys()].filter(k => !storedKeys.has(k)).length;
  const multiAccepted = liveMode ? 0 : [...accepted.values()].filter(n => n > 1).length; // with the live API a repeat is an update (200), not a second vote
  return { storedVotes: stored.length, fansAccepted: accepted.size, duplicatesInDb: dup, lostVotes: lost, doubleAccepted: multiAccepted, unexplainedRows: stored.length - accepted.size };
}

const state = await (await fetch(new URL('/api/state', target))).json();
let control = null;
if (liveMode) {
  const ADMIN = { email: 'admin@ensayo.votacoac.test', name: 'Administración ensayo', password: 'Ensayo-Admin-2027-largo' };
  const post = (url, body, extra = {}) => fetch(new URL(url, target), { method: 'POST', headers: { origin: target.origin, 'content-type': 'application/json', 'x-requested-with': 'VotaCOAC', ...extra }, body: JSON.stringify(body) });
  let res = await post('/api/auth/login', ADMIN); if (res.status !== 200) res = await post('/api/auth/register', ADMIN, { 'oai-authenticated-user-email': ADMIN.email });
  const owner = res.headers.getSetCookie()[0].split(';')[0];
  control = async (action, extra = {}) => { const cur = await (await fetch(new URL('/api/admin/live', target), { headers: { cookie: owner } })).json(); const r = await post('/api/admin/live', { action, revision: cur.revision, ...extra }, { cookie: owner }); if (r.status !== 200) throw new Error(`${action}: ${r.status} ${await r.text()}`); return r.json(); };
  await control('start_contest', { confirm: 'INICIAR COAC 2027' }).catch(e => console.log('  (concurso ya iniciado)', e.message.slice(0, 80)));
  await control('start_session', { sessionId: state.catalog.sessions[0].id }).catch(e => console.log('  (sesión)', e.message.slice(0, 80)));
}
const open = state.catalog.sessions.flatMap(s => s.performances).filter(p => Date.parse(p.actTime) <= Date.now());
if (!open.length) { console.error('No hay ninguna actuación abierta en el ensayo. Ejecuta seed.mjs sin --start-in-minutes.'); process.exit(1); }
mkdirSync(out, { recursive: true }); const report = [];
for (const [index, vus] of stages.entries()) {
  const p = open[index % open.length]; const group = state.catalog.groups.find(g => g.id === p.groupId);
  process.stdout.write(`\n▶ ${vus} usuarios simultáneos · votando «${group.name}» (${p.id}) durante ${holdSeconds}s… `);
  if (control) await control('start_performance', { performanceId: p.id });
  const r = await stage(vus, { ...p, category: group.category });
  const check = integrity(p.id, r.accepted); delete r.accepted;
  const row = { ...r, integrity: check }; report.push(row);
  const s = r.client.routes['GET /api/state'] || {}; const lv = r.client.routes['GET /api/live']; const v = r.client.routes['POST /api/votes apto'] || {};
  console.log(`hecho\n  /api/state p50 ${s.p50} ms · p95 ${s.p95} ms · p99 ${s.p99} ms ${lv ? `| /api/live p95 ${lv.p95} ms ` : ''}| voto p50 ${v.p50} ms · p95 ${v.p95} ms | estados ${JSON.stringify(r.client.status)} | BD ocupada ${(r.server.db.utilisation * 100).toFixed(0)} % · ${r.server.db.queriesPerSecond} consultas/s | votos guardados ${check.storedVotes}, duplicados ${check.duplicatesInDb}, perdidos ${check.lostVotes}`);
  writeFileSync(path.join(out, `load-${arg('label', 'base')}-${new Date().toISOString().slice(0, 10)}.json`), JSON.stringify(report, null, 2));
  if (r.client.routes['GET /api/state']?.p95 > 15000) { console.log('  Latencia inaceptable: se detiene la progresión.'); break; }
}

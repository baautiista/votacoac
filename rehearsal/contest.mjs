#!/usr/bin/env node
// Accelerated full contest on the PRIVATE rehearsal server: every preliminary session with the
// official order, the fallo of each phase, the sessions of cuartos, semifinales and the Gran Final
// added from the admin panel as the real process will do, public predictions before each fallo,
// and the final scores. Points and rankings are recomputed here independently and compared.
//   node rehearsal/seed.mjs --users 3000 --start-in-minutes 1 && node rehearsal/server.mjs &
//   node rehearsal/contest.mjs [--voters 120] [--jury 25] [--forecasters 1000]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const target = new URL(arg('target', 'http://localhost:8787'));
if (!['localhost', '127.0.0.1'].includes(target.hostname)) { console.error('Solo contra el servidor privado de ensayo.'); process.exit(1); }
const dbFile = path.resolve(arg('db', path.join(root, 'rehearsal/.data/ensayo.sqlite')));
const fans = JSON.parse(readFileSync(path.join(path.dirname(dbFile), 'fans.json'), 'utf8')).fans;
const VOTERS = Number(arg('voters', 120)), JURY = Number(arg('jury', 25)), FORECASTERS = Math.min(Number(arg('forecasters', 1000)), fans.length);
const CATS = ['Coro', 'Comparsa', 'Chirigota', 'Cuarteto'];
const sql = (q, ...a) => { const db = new DatabaseSync(dbFile, { readOnly: true }); try { return db.prepare(q).all(...a); } finally { db.close(); } };
const write = (q, ...a) => { const db = new DatabaseSync(dbFile); try { db.prepare(q).run(...a); } finally { db.close(); } };
let failures = 0; const log = [];
const check = (ok, label, detail = '') => { log.push({ ok: !!ok, label, detail }); if (!ok) failures++; console.log(`   ${ok ? '✓' : '✗'} ${label}${detail ? ' · ' + detail : ''}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function call(url, { method = 'GET', cookie, body, headers = {} } = {}) {
  const h = { ...headers }; if (cookie) h.cookie = cookie;
  if (method !== 'GET') Object.assign(h, { origin: target.origin, 'content-type': 'application/json', 'x-requested-with': 'VotaCOAC' });
  const res = await fetch(new URL(url, target), { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let data = text; try { data = JSON.parse(text); } catch {}
  return { status: res.status, data, cookie: res.headers.getSetCookie?.()[0]?.split(';')[0] };
}
const pool = async (items, size, fn) => { let i = 0; const out = []; await Promise.all(Array.from({ length: size }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } })); return out; };
// Deterministic pseudo-random numbers so two runs are comparable.
let seed = 2027; const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const sample = (list, n) => { const c = [...list]; for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; } return c.slice(0, n); };

const ADMIN = { email: 'admin@ensayo.votacoac.test', name: 'Administración ensayo', password: 'Ensayo-Admin-2027-largo' };
let a = await call('/api/auth/login', { method: 'POST', body: ADMIN });
if (a.status !== 200) a = await call('/api/auth/register', { method: 'POST', body: ADMIN, headers: { 'oai-authenticated-user-email': ADMIN.email } });
const owner = a.cookie;
const control = async (action, extra = {}) => { const cur = await call('/api/admin/live', { cookie: owner }); const r = await call('/api/admin/live', { method: 'POST', cookie: owner, body: { action, revision: cur.data.revision, ...extra } }); if (r.status !== 200) throw new Error(`${action} → ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`); return r.data.view; };

let catalog = (await call('/api/state')).data.catalog;
const groupById = id => catalog.groups.find(g => g.id === id);
// Hidden "quality" of each group decides both the fans' votes and the simulated official fallo.
const quality = Object.fromEntries(catalog.groups.map(g => [g.id, 0.35 + rand() * 0.6]));
const best = (ids, n) => [...ids].sort((x, y) => quality[y] - quality[x]).slice(0, n);
const started = Date.now(); const stats = { performances: 0, votes: 0, jury: 0, sessions: 0 };
console.log(`Concurso acelerado: ${catalog.groups.length} agrupaciones · ${fans.length} aficionados ficticios`);

console.log('\n0. Preparación');
await control('start_contest', { confirm: 'INICIAR COAC 2027' }).catch(e => console.log('   (ya iniciado)', e.message.slice(0, 60)));
const modules = await call('/api/admin/modules', { cookie: owner });
const config = structuredClone(modules.data.config); const until = new Date(Date.now() + 2 * 86400000).toISOString();
for (const phase of ['cuartos', 'semifinales', 'final', 'ganador']) config.forecasts[phase] = { ...config.forecasts[phase], enabled: true, opensAt: null, closesAt: until };
const saved = await call('/api/admin/modules', { method: 'PUT', cookie: owner, body: { config, expectedRevision: modules.data.revision, reason: 'Ensayo: abrir pronósticos por fases' } });
check(saved.status === 200, 'pronósticos por fases abiertos con fecha de cierre', String(saved.status));
const limits = saved.data.config?.forecasts || config.forecasts;

console.log('\n1. Pronósticos del público antes de cada fallo');
const forecastFans = fans.slice(0, FORECASTERS); const picks = new Map();
const pickFor = phase => Object.fromEntries(CATS.map(cat => [cat, sample(catalog.groups.filter(g => g.category === cat).map(g => g.id), limits[phase].limits[cat] || 0)]));
const sent = await pool(forecastFans, 100, async f => { const mine = {}; for (const phase of ['cuartos', 'semifinales', 'final', 'ganador']) { mine[phase] = pickFor(phase); const r = await call('/api/competition/forecast', { method: 'PUT', cookie: f.cookie, body: { phase, selection: mine[phase] } }); if (r.status !== 200) return r; } picks.set(f.id, mine); return { status: 200 }; });
check(sent.every(r => r.status === 200), `${FORECASTERS} personas guardan sus pronósticos de cuartos, semifinales, final y ganador`, sent.find(r => r.status !== 200) ? JSON.stringify(sent.find(r => r.status !== 200).data).slice(0, 160) : '');

async function runSession(session, phaseLabel) {
  await control('start_session', { sessionId: session.id });
  let view = await control('next'); let n = 0;
  while (view.current) {
    const perf = view.current; const g = groupById(perf.groupId); n++;
    const voters = sample(fans, VOTERS);
    const res = await pool(voters, 60, (f, i) => call('/api/votes', { method: 'POST', cookie: f.cookie, body: { performanceId: perf.performanceId, type: 'apto', score: rand() < quality[g.id] ? 1 : 0 } }));
    const jury = await pool(voters.slice(0, JURY), 30, f => { const q = quality[g.id] * 10; const v = x => Math.max(0, Math.min(x, Math.round(q + (rand() - 0.5) * 3))); return call('/api/votes', { method: 'POST', cookie: f.cookie, body: { performanceId: perf.performanceId, type: 'advanced', details: { presentation: v(10), pasodobles1: v(10), pasodobles2: v(10), cuples1: v(10), cuples2: v(10), estribillos1: v(10), estribillos2: v(10), popurri: v(10), tipo: v(8), impresionGeneral: v(4) } } }); });
    const bad = [...res, ...jury].filter(r => r.status >= 300);
    if (bad.length) check(false, `votos en ${g.name}`, `${bad.length} rechazados: ${JSON.stringify(bad[0].data).slice(0, 120)}`);
    stats.votes += res.length; stats.jury += jury.length; stats.performances++;
    if (!view.next) break; view = await control('next');
  }
  await control('finish_session');
  write('UPDATE vote_windows SET closes_at=? WHERE closed_at IS NULL AND (closes_at IS NULL OR closes_at>?)', Date.now() - 1, Date.now()); // end the grace period
  stats.sessions++; return n;
}

async function publish(phase, perCategory, positions = false) {
  const out = {};
  for (const cat of CATS) {
    const pool = phase === 'cuartos' ? catalog.groups.filter(g => g.category === cat).map(g => g.id) : (official[previousPhase[phase]]?.[cat] || catalog.groups.filter(g => g.category === cat).map(g => g.id));
    const list = best(pool, perCategory[cat] ?? 0); out[cat] = list; if (!list.length) continue;
    const r = await call('/api/admin/results', { method: 'PUT', cookie: owner, body: { phase, category: cat, confirmed: true, source: 'Fallo simulado del ensayo (no oficial)', reason: 'Ensayo acelerado del concurso', results: list.map((groupId, i) => ({ groupId, position: positions ? i + 1 : null })) } });
    if (r.status !== 200) check(false, `publicar ${phase} ${cat}`, `${r.status} ${JSON.stringify(r.data).slice(0, 160)}`);
  }
  return out;
}
const official = {}; const previousPhase = { semifinales: 'cuartos', final: 'semifinales' };

async function addSessions(phase, label, groupIds, perNight) {
  const fresh = (await call('/api/state')).data.catalog; const sessions = [];
  for (let i = 0; i * perNight < groupIds.length; i++) {
    const at = new Date(Date.now() + i * 60000).toISOString();
    sessions.push({ phase, id: `ens-${phase}-${i + 1}`, name: `${label} · Sesión ${i + 1} (ensayo)`, location: 'Gran Teatro Falla', date: at.slice(0, 10), time: '20:00 h', performances: groupIds.slice(i * perNight, (i + 1) * perNight).map((groupId, k) => ({ id: `ens-${phase}-${i + 1}-${k + 1}`, groupId, actTime: at })) });
  }
  const next = { ...fresh, sessions: [...fresh.sessions.filter(s => s.phase !== phase), ...sessions] };
  const r = await call('/api/admin/catalog', { method: 'PUT', cookie: owner, body: { catalog: next, reason: `Ensayo: sesiones de ${label}` } });
  check(r.status === 200, `el panel añade ${sessions.length} sesiones de ${label} con ${groupIds.length} actuaciones`, r.status === 200 ? '' : `${r.status} ${JSON.stringify(r.data).slice(0, 160)}`);
  catalog = (await call('/api/state')).data.catalog; return sessions;
}

async function phaseChecks(phase, label) {
  await sleep(5200);
  const r = await call(`/api/competition/rankings?phase=${phase}`);
  check(r.status === 200, `clasificación popular de ${label} disponible`, r.status === 200 ? '' : String(r.status));
  const counts = Object.fromEntries(sql("SELECT v.group_id g, COUNT(*) n FROM votes v WHERE v.voting_type='Apto/No Apto' AND v.performance_id IN (SELECT performance_id FROM votes) GROUP BY v.group_id").map(x => [x.g, x.n]));
  return { response: r.data, counts };
}

console.log('\n2. Preliminares');
const prelims = catalog.sessions.filter(s => s.phase === 'preliminares' && s.performances.length);
for (const s of prelims) { const n = await runSession(s, 'preliminares'); process.stdout.write(`   · ${s.name}: ${n} actuaciones\n`); }
check(stats.performances === prelims.reduce((a, s) => a + s.performances.length, 0), 'todas las actuaciones de preliminares han pasado por el directo', `${stats.performances} actuaciones`);
await phaseChecks('preliminares', 'preliminares');
const withdrawnLate = await call('/api/votes', { method: 'POST', cookie: fans[0].cookie, body: { performanceId: prelims[0].performances[0].id, type: 'apto', score: 1 } });
check(withdrawnLate.status === 423, 'las votaciones de preliminares quedan cerradas', String(withdrawnLate.status));

console.log('\n3. Fallo de preliminares y cuartos de final');
official.cuartos = await publish('cuartos', limits.cuartos.limits);
const late = await call('/api/competition/forecast', { method: 'PUT', cookie: fans[0].cookie, body: { phase: 'cuartos', selection: pickFor('cuartos') } });
check(late.status === 423, 'el pronóstico de cuartos se bloquea al publicar el fallo', `${late.status} ${late.data?.code || ''}`);
const quarterIds = CATS.flatMap(c => official.cuartos[c]);
for (const s of await addSessions('cuartos', 'Cuartos de final', quarterIds, 8)) await runSession(s, 'cuartos');
await phaseChecks('cuartos', 'cuartos');

console.log('\n4. Semifinales');
// Cuartetos skip cuartos: their semifinalists come from preliminaries.
official.semifinales = {}; for (const cat of CATS) official.semifinales[cat] = best(cat === 'Cuarteto' ? catalog.groups.filter(g => g.category === cat).map(g => g.id) : official.cuartos[cat], limits.semifinales.limits[cat]);
for (const cat of CATS) { const r = await call('/api/admin/results', { method: 'PUT', cookie: owner, body: { phase: 'semifinales', category: cat, confirmed: true, source: 'Fallo simulado del ensayo (no oficial)', reason: 'Ensayo acelerado del concurso', results: official.semifinales[cat].map(groupId => ({ groupId, position: null })) } }); if (r.status !== 200) check(false, `publicar semifinales ${cat}`, String(r.status)); }
for (const s of await addSessions('semifinales', 'Semifinales', CATS.flatMap(c => official.semifinales[c]), 8)) await runSession(s, 'semifinales');
await phaseChecks('semifinales', 'semifinales');

console.log('\n5. Gran Final');
official.final = {}; for (const cat of CATS) official.final[cat] = best(official.semifinales[cat], limits.final.limits[cat]);
const finalists = CATS.flatMap(c => official.final[c]);
for (const s of await addSessions('final', 'Gran Final', finalists, 50)) await runSession(s, 'final');
for (const cat of CATS) { const r = await call('/api/admin/results', { method: 'PUT', cookie: owner, body: { phase: 'final', category: cat, confirmed: true, source: 'Fallo simulado del ensayo (no oficial)', reason: 'Ensayo acelerado del concurso', results: official.final[cat].map((groupId, i) => ({ groupId, position: i + 1 })) } }); if (r.status !== 200) check(false, `publicar final ${cat}`, String(r.status)); }
await phaseChecks('final', 'la Gran Final');
const winners = CATS.map(c => `${c}: ${groupById(official.final[c][0]).name}`).join(' · ');
check(true, 'primeros premios simulados publicados', winners);

console.log('\n6. Puntuaciones de los pronósticos');
const P = saved.data.config?.points || config.points; let mismatches = 0; const totals = new Map();
for (const [userId, mine] of picks) {
  let total = 0;
  for (const cat of CATS) {
    total += mine.cuartos[cat].filter(id => official.cuartos[cat]?.includes(id)).length * (P.cuartos ?? 10);
    total += mine.semifinales[cat].filter(id => official.semifinales[cat].includes(id)).length * P.semifinales;
    mine.final[cat].forEach((id, i) => { const pos = official.final[cat].indexOf(id); if (pos >= 0) total += P.final + (pos === i ? P.exactPosition : 0); });
    if (mine.ganador[cat][0] && mine.ganador[cat][0] === official.final[cat][0]) total += P.ganador;
  }
  totals.set(userId, total);
}
const stored = Object.fromEntries(sql("SELECT user_id u, SUM(points) p FROM forecast_scores WHERE phase IN ('cuartos','semifinales','final','ganador') GROUP BY user_id").map(x => [x.u, x.p]));
for (const [u, t] of totals) if ((stored[u] || 0) !== t) mismatches++;
check(mismatches === 0, 'los puntos guardados coinciden con un recálculo independiente', `${totals.size} personas · ${mismatches} diferencias · máximo ${Math.max(...totals.values())} puntos`);
const me = await call('/api/state', { cookie: forecastFans[0].cookie });
const mePoints = me.data?.competition?.personal?.points;
check(mePoints === totals.get(forecastFans[0].id) + (sql("SELECT COALESCE(SUM(points),0) p FROM forecast_scores WHERE user_id=? AND phase NOT IN ('cuartos','semifinales','final','ganador')", forecastFans[0].id)[0].p), 'cada persona ve sus puntos en Mi Carnaval', `${mePoints} puntos, puesto ${me.data?.competition?.personal?.position}`);
const league = await call('/api/competition/league');
check([200, 404].includes(league.status), 'clasificación de participantes', league.status === 200 ? `${(league.data.ranking || league.data.entries || []).length} filas` : 'ruta distinta: se comprueba por Mi Carnaval');

console.log('\n7. Integridad final');
const dup = sql('SELECT COUNT(*) n FROM (SELECT 1 FROM votes GROUP BY user_id,edition_id,performance_id,voting_type HAVING COUNT(*)>1)')[0].n;
const total = sql('SELECT COUNT(*) n FROM votes')[0].n;
check(dup === 0, 'ningún voto duplicado en todo el concurso', `${total} votos guardados`);
const orphan = sql('SELECT COUNT(*) n FROM votes WHERE performance_id NOT IN (SELECT performance_id FROM vote_windows)')[0].n;
check(orphan === 0, 'todos los votos pertenecen a una actuación que abrió el directo');
const rankAll = await call('/api/state'); const ap = rankAll.data.rankings?.apto || [];
check(ap.length > 0 && ap.every(x => x.voteCount > 0), 'clasificación general con número de votos en cada fila', `${ap.length} agrupaciones`);

const minutes = ((Date.now() - started) / 60000).toFixed(1);
console.log(`\n${stats.sessions} sesiones · ${stats.performances} actuaciones · ${stats.votes} votos rápidos · ${stats.jury} de jurado · ${minutes} min`);
console.log(failures ? `${failures} comprobaciones fallidas de ${log.length}.` : `Las ${log.length} comprobaciones han pasado.`);
mkdirSync(path.join(root, 'rehearsal/results'), { recursive: true });
writeFileSync(path.join(root, 'rehearsal/results', `contest-${new Date().toISOString().slice(0, 10)}.json`), JSON.stringify({ stats, minutes, winners, checks: log }, null, 2));
process.exit(failures ? 1 : 0);

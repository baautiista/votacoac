#!/usr/bin/env node
// Simulated contest night against the PRIVATE rehearsal server (localhost only), following the
// 18 steps of the brief. Each step is checked against the API and, where it matters, against the
// rehearsal database itself. Exit code 1 if any check fails.
//   node rehearsal/night.mjs [--target http://localhost:8787] [--fans 2000] [--peak 2000]
// Requires the live-control API (server/live.mjs). Seed the database first with
//   node rehearsal/seed.mjs --users 3000 --start-in-minutes 5
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const target = new URL(arg('target', 'http://localhost:8787'));
if (!['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)) { console.error('Solo contra el servidor privado de ensayo.'); process.exit(1); }
const dbFile = path.resolve(arg('db', path.join(root, 'rehearsal/.data/ensayo.sqlite')));
const fans = JSON.parse(readFileSync(path.join(path.dirname(dbFile), 'fans.json'), 'utf8')).fans.slice(0, Number(arg('fans', 2000)));
const peak = Number(arg('peak', fans.length));
const sql = (q, ...a) => { const db = new DatabaseSync(dbFile, { readOnly: true }); try { return db.prepare(q).all(...a); } finally { db.close(); } };

const results = []; let failures = 0; let step = 0;
const check = (ok, label, detail = '') => { results.push({ step, ok: !!ok, label, detail }); if (!ok) failures++; console.log(`   ${ok ? '✓' : '✗'} ${label}${detail ? ' · ' + detail : ''}`); };
const title = text => { step++; console.log(`\n${step}. ${text}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function call(url, { method = 'GET', cookie, body, headers = {}, ip = '10.9.9.9' } = {}) {
  const h = { 'x-rehearsal-ip': ip, ...headers }; if (cookie) h.cookie = cookie;
  if (method !== 'GET') Object.assign(h, { origin: target.origin, 'content-type': 'application/json', 'x-requested-with': 'VotaCOAC' });
  const t = performance.now();
  try {
    const res = await fetch(new URL(url, target), { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    const text = await res.text(); let data = text; try { data = JSON.parse(text); } catch {}
    return { status: res.status, data, ms: performance.now() - t, cookie: res.headers.getSetCookie?.()[0]?.split(';')[0] };
  } catch (error) { return { status: 0, error: String(error), ms: performance.now() - t }; }
}
const pool = async (items, size, fn) => { const out = []; let i = 0; await Promise.all(Array.from({ length: size }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } })); return out; };
const pct = (list, p) => { const a = [...list].sort((x, y) => x - y); return a.length ? Math.round(a[Math.min(a.length - 1, Math.floor(a.length * p))]) : null; };
const ipOf = i => `10.${(i >> 10) & 255}.${(i >> 2) & 255}.1`; // four fans per public IP

// --- administration -------------------------------------------------------
const ADMIN = { email: 'admin@ensayo.votacoac.test', name: 'Administración ensayo', password: 'Ensayo-Admin-2027-largo' };
let admin = await call('/api/auth/login', { method: 'POST', body: ADMIN });
if (admin.status !== 200) admin = await call('/api/auth/register', { method: 'POST', body: ADMIN, headers: { 'oai-authenticated-user-email': ADMIN.email } });
const owner = admin.cookie;
const control = async (action, extra = {}) => {
  const current = await call('/api/admin/live', { cookie: owner });
  return call('/api/admin/live', { method: 'POST', cookie: owner, body: { action, revision: current.data.revision, ...extra } });
};
const live = () => call('/api/live');

const state0 = await call('/api/state');
const catalog = state0.data.catalog;
const night = catalog.sessions.find(s => s.performances.length);
const perfs = [...night.performances].sort((a, b) => Date.parse(a.actTime) - Date.parse(b.actTime));
const groupOf = id => catalog.groups.find(g => g.id === catalog.sessions.flatMap(s => s.performances).find(p => p.id === id)?.groupId);
const jury = cat => ({ presentation: 8, pasodobles1: 7, pasodobles2: 8, cuples1: 6, cuples2: 7, estribillos1: 8, estribillos2: 6, popurri: 9, tipo: 6, impresionGeneral: 3, ...(cat ? {} : {}) });
console.log(`Ensayo: ${catalog.edition.name} · ${night.name} con ${perfs.length} actuaciones · ${fans.length} aficionados`);
if (admin.status >= 300) { console.error('No se pudo entrar como administración del ensayo', admin.status, admin.data); process.exit(1); }

title('Usuarios entrando antes de comenzar');
const arrivals = await pool(fans, 200, (f, i) => call('/api/state', { cookie: f.cookie, ip: ipOf(i) }));
check(arrivals.every(r => r.status === 200), `${fans.length} aficionados cargan la portada`, `p95 ${pct(arrivals.map(r => r.ms), 0.95)} ms`);
const liveFirst = await pool(fans, 200, (f, i) => call('/api/live', { ip: ipOf(i) }));
check(liveFirst.every(r => r.status === 200), 'el estado del directo responde a todos', `p95 ${pct(liveFirst.map(r => r.ms), 0.95)} ms`);

title('Cuenta atrás');
let view = (await live()).data;
check(view.contest.started === false, 'el concurso aparece como no iniciado');
check(!!view.contest.startsAt, 'hay fecha de inicio para la cuenta atrás', view.contest.startsAt);
const early = await call('/api/votes', { method: 'POST', cookie: fans[0].cookie, body: { performanceId: perfs[0].id, type: 'apto', score: 1 } });
check(early.status === 423, 'votar antes de INICIAR COAC 2027 está bloqueado', `${early.status} ${early.data?.code || ''}`);

title('Inicio de la sesión');
const noConfirm = await control('start_contest');
check(noConfirm.status >= 400, 'INICIAR COAC 2027 sin confirmación escrita se rechaza', String(noConfirm.status));
const started = await control('start_contest', { confirm: 'INICIAR COAC 2027' });
check(started.status === 200, 'INICIAR COAC 2027 con confirmación', `${started.status} ${started.data?.code || ''} ${started.status !== 200 ? JSON.stringify(started.data?.preflight || started.data).slice(0, 300) : ''}`);
const session = await control('start_session', { sessionId: night.id });
check(session.status === 200 && session.data.view.status === 'live', 'la sesión se inicia', session.data?.view?.session?.name);
check(session.data?.view?.next?.performanceId === perfs[0].id, 'la primera agrupación aparece como próxima', groupOf(perfs[0].id)?.name);

title('Primera agrupación actuando');
let r = await control('next');
check(r.data?.view?.current?.performanceId === perfs[0].id, 'agrupación en escena', `${r.data?.view?.current?.name} · nº ${r.data?.view?.current?.number}`);
const t0 = Date.now(); let seen = 0;
const propagate = await pool(fans.slice(0, 300), 100, (f, i) => call('/api/live', { ip: ipOf(i) }));
seen = propagate.filter(x => x.data?.current?.performanceId === perfs[0].id).length;
check(seen >= 290, 'los usuarios ven el cambio sin recargar (consulta del directo)', `${seen}/300 en ${Date.now() - t0} ms (caché de 2 s)`);

title('Apertura de votaciones');
view = (await live()).data;
check(view.current?.vote?.open === true, 'la votación de la agrupación en escena está abierta');
const notYet = await call('/api/votes', { method: 'POST', cookie: fans[1].cookie, body: { performanceId: perfs[1].id, type: 'apto', score: 1 } });
check(notYet.status === 423, 'la siguiente agrupación todavía no admite votos', `${notYet.status} ${notYet.data?.code || ''}`);

title('Votos rápidos');
const quick = fans.slice(0, Math.round(fans.length * 0.7));
const qv = await pool(quick, 300, (f, i) => call('/api/votes', { method: 'POST', cookie: f.cookie, ip: ipOf(i), body: { performanceId: perfs[0].id, type: 'apto', score: i % 5 ? 1 : 0 } }));
check(qv.every(x => x.status === 201), `${quick.length} votos APTO / NO APTO aceptados`, `p50 ${pct(qv.map(x => x.ms), 0.5)} ms · p95 ${pct(qv.map(x => x.ms), 0.95)} ms`);
// double taps and a fan who changes their mind
const taps = await Promise.all([1, 2, 3].map(() => call('/api/votes', { method: 'POST', cookie: fans[0].cookie, body: { performanceId: perfs[0].id, type: 'apto', score: 1 } })));
check(taps.every(x => x.status === 200 || x.status === 201), 'tres pulsaciones seguidas no dan error', taps.map(x => x.status).join(','));
let rows = sql("SELECT COUNT(*) n, COUNT(DISTINCT user_id) u FROM votes WHERE performance_id=? AND voting_type='Apto/No Apto'", perfs[0].id)[0];
check(rows.n === quick.length && rows.u === quick.length, 'una sola fila por aficionado', `${rows.n} filas, ${rows.u} personas`);

title('Puntuaciones como jurado');
const juryFans = fans.slice(0, Math.round(fans.length * 0.2));
const jv = await pool(juryFans, 200, (f, i) => call('/api/votes', { method: 'POST', cookie: f.cookie, ip: ipOf(i), body: { performanceId: perfs[0].id, type: 'advanced', details: jury() } }));
check(jv.every(x => x.status === 201), `${juryFans.length} puntuaciones de jurado aceptadas`, `p95 ${pct(jv.map(x => x.ms), 0.95)} ms · total ${jv[0]?.data?.score}`);
const bad = await call('/api/votes', { method: 'POST', cookie: fans[0].cookie, body: { performanceId: perfs[0].id, type: 'advanced', details: { ...jury(), tipo: 99 } } });
check(bad.status === 400, 'una puntuación fuera de límites se rechaza en el servidor');
const forged = await call('/api/votes', { method: 'POST', cookie: fans[1].cookie, body: { performanceId: perfs[0].id, type: 'advanced', score: 99999, details: jury() } });
check(forged.status < 300 && forged.data?.score === jv[0]?.data?.score, 'el total lo calcula el servidor, no el navegador', `${forged.data?.score}`);
const fix = await call('/api/votes', { method: 'POST', cookie: fans[0].cookie, body: { performanceId: perfs[0].id, type: 'advanced', details: { ...jury(), popurri: 10 } } });
check(fix.status === 200, 'corregir la puntuación mientras está abierta', String(fix.status));
rows = sql('SELECT voting_type t, COUNT(*) n, COUNT(DISTINCT user_id) u FROM votes WHERE performance_id=? GROUP BY voting_type', perfs[0].id);
check(rows.every(x => x.n === x.u), 'alternar entre voto rápido y jurado no crea votos extra', rows.map(x => `${x.t}: ${x.n}`).join(' · '));

title('Cambio de agrupación');
r = await control('next');
check(r.data?.view?.current?.performanceId === perfs[1].id, 'pasa a la siguiente', r.data?.view?.current?.name);
check(r.data?.view?.previous?.vote?.open === true, 'la anterior mantiene un margen para votar', r.data?.view?.previous?.vote?.closesAt);

title('Usuarios perdiendo la conexión');
// A request that reaches the server but whose answer is lost, then retried: must stay one vote.
const lossy = fans.slice(0, 400);
await pool(lossy, 200, async (f, i) => { const body = { performanceId: perfs[1].id, type: 'apto', score: 1 }; const ctrl = new AbortController(); const p = fetch(new URL('/api/votes', target), { method: 'POST', signal: ctrl.signal, headers: { cookie: f.cookie, origin: target.origin, 'content-type': 'application/json', 'x-requested-with': 'VotaCOAC', 'x-rehearsal-ip': ipOf(i) }, body: JSON.stringify(body) }).catch(() => null); if (i % 2) ctrl.abort(); await p; return call('/api/votes', { method: 'POST', cookie: f.cookie, ip: ipOf(i), body }); });
await sleep(300);
rows = sql("SELECT COUNT(*) n, COUNT(DISTINCT user_id) u FROM votes WHERE performance_id=? AND voting_type='Apto/No Apto'", perfs[1].id)[0];
check(rows.n === lossy.length && rows.u === lossy.length, 'reintentos tras cortes: ni votos perdidos ni duplicados', `${rows.n} filas para ${lossy.length} aficionados`);
const lostDraft = await call('/api/state', { cookie: fans[0].cookie });
check(lostDraft.data?.personal?.votes?.some(v => v.performanceId === perfs[0].id && v.votingType === 'Avanzado'), 'al volver, el aficionado recupera su puntuación de jurado guardada');

title('Retraso de una actuación');
r = await control('notice', { text: 'La sesión va con 10 minutos de retraso', delayMinutes: 10 });
view = (await live()).data;
check(r.status === 200 && r.data.view.delayMinutes === 10, 'se publica el retraso', r.data?.view?.notice);
check(r.data?.view?.current?.performanceId === perfs[1].id, 'el retraso no cambia la agrupación en escena');

title('Descanso');
r = await control('break', { minutes: 20 });
check(r.data?.view?.status === 'break' && !!r.data.view.breakUntil, 'descanso activo con hora de vuelta', r.data?.view?.breakUntil);
r = await control('resume');
check(r.data?.view?.status === 'live', 'se reanuda la sesión');

title('Modificación del orden');
const remaining = perfs.slice(2).map(p => p.id); const swapped = [perfs[0].id, perfs[1].id, remaining[1], remaining[0], ...remaining.slice(2)];
r = await control('reorder', { sessionId: night.id, order: swapped });
check(r.status === 200 && r.data.view.next?.performanceId === remaining[1], 'el nuevo orden se refleja en la próxima agrupación', groupOf(remaining[1])?.name);

title('Baja de una agrupación');
r = await control('withdraw', { performanceId: remaining[1] });
check(r.status === 200 && r.data.view.next?.performanceId === remaining[0], 'la baja se salta en el orden', `próxima: ${groupOf(remaining[0])?.name}`);
const ghost = await call('/api/votes', { method: 'POST', cookie: fans[2].cookie, body: { performanceId: remaining[1], type: 'apto', score: 1 } });
check(ghost.status === 423 || ghost.status === 404, 'no se puede votar a una agrupación dada de baja', String(ghost.status));

title('Pico de usuarios simultáneos');
r = await control('next');
const current = r.data?.view?.current?.performanceId;
const peakFans = fans.slice(0, peak);
const t1 = performance.now();
const peakResults = await pool(peakFans, 1000, async (f, i) => { const a = await call('/api/live', { ip: ipOf(i) }); const b = await call('/api/votes', { method: 'POST', cookie: f.cookie, ip: ipOf(i), body: { performanceId: current, type: 'apto', score: 1 } }); const c = await call('/api/state', { cookie: f.cookie, ip: ipOf(i) }); return [a, b, c]; });
const secs = (performance.now() - t1) / 1000; const votesOk = peakResults.filter(x => x[1].status === 201).length;
check(votesOk === peakFans.length, `${peakFans.length} personas votan a la vez`, `${votesOk} votos en ${secs.toFixed(1)} s (${Math.round(votesOk / secs)} votos/s) · voto p95 ${pct(peakResults.map(x => x[1].ms), 0.95)} ms · portada p95 ${pct(peakResults.map(x => x[2].ms), 0.95)} ms`);
check(peakResults.every(x => x.every(y => y.status > 0 && y.status < 500)), 'ningún error de servidor durante el pico');

title('Cierre de la sesión');
for (let i = 0; i < 10; i++) { const v = (await live()).data; if (!v.next) break; await control('next'); }
r = await control('finish_session');
check(r.status === 200 && ['finished', 'idle'].includes(r.data.view.status), 'la sesión se cierra', r.data?.view?.status);
const grace = sql('SELECT closes_at c, closed_at x FROM vote_windows WHERE performance_id=?', current)[0];
check(grace && (grace.x || (grace.c && grace.c <= Date.now() + 121 * 60000)), 'la última votación queda con hora de cierre', grace?.c ? new Date(grace.c).toISOString() : 'cerrada');
// Time travel inside the private database only: jump to the end of the grace period.
{ const w = new DatabaseSync(dbFile); w.prepare('UPDATE vote_windows SET closes_at=? WHERE closed_at IS NULL').run(Date.now() - 1000); w.close(); }
await sleep(2100);
const after = await call('/api/votes', { method: 'POST', cookie: fans[fans.length - 1].cookie, body: { performanceId: current, type: 'apto', score: 0 } });
check(after.status === 423, 'al acabar el margen no se admiten votos ni cambios', `${after.status} ${after.data?.code || ''}`);

title('Publicación de clasificaciones');
await sleep(5200); // public aggregate cache
const pub = await call('/api/state');
const apto = pub.data.rankings.apto; const dbCounts = Object.fromEntries(sql("SELECT group_id g, COUNT(*) n FROM votes WHERE voting_type='Apto/No Apto' GROUP BY group_id").map(x => [x.g, x.n]));
check(apto.length > 0 && apto.every(x => dbCounts[x.groupId] === x.voteCount), 'la clasificación pública coincide con los votos guardados', apto.slice(0, 3).map(x => `${x.groupName} ${Math.round(x.averageScore)} % (${x.voteCount})`).join(' · '));
check(apto.every(x => typeof x.voteCount === 'number'), 'cada fila muestra su número de votos');

title('Generación de diseños para redes');
// The designs are drawn in the admin's browser (see rehearsal/screens.mjs); the server supplies the data.
const social = await call('/api/admin/social/data', { cookie: owner });
const sections = social.data?.sections || [];
check(social.status === 200 && sections.some(x => x.groupId === groupOf(perfs[0].id)?.id), 'el panel recibe los datos de la noche para los diseños', `${sections.length} apartados puntuados`);
const monitor = await call('/api/admin/monitor', { cookie: owner });
check(monitor.status === 200, 'el panel de seguimiento responde', monitor.data?.live?.status);
const backup = await call('/api/admin/backup', { cookie: owner });
check(backup.status === 200 && backup.data?.format, 'la copia de seguridad se descarga desde el panel', `${Math.round(JSON.stringify(backup.data).length / 1024)} KB`);
const fanBackup = await call('/api/admin/backup', { cookie: fans[3].cookie });
check(fanBackup.status === 403, 'un aficionado no puede descargar la copia');

title('Preparación automática de la siguiente jornada');
const adminView = await call('/api/admin/live', { cookie: owner });
view = (await live()).data;
check(!!view.nextSession && view.nextSession.id !== night.id, 'la web anuncia la siguiente sesión', view.nextSession?.name);
check(Array.isArray(adminView.data?.suggestions), 'el panel muestra sugerencias para confirmar desde el móvil', (adminView.data?.suggestions || []).map(s => s.label || s.action || s.type).join(' · '));

const total = sql('SELECT COUNT(*) n FROM votes')[0].n; const dup = sql('SELECT COUNT(*) n FROM (SELECT 1 FROM votes GROUP BY user_id,edition_id,performance_id,voting_type HAVING COUNT(*)>1)')[0].n;
console.log(`\nVotos totales guardados: ${total} · duplicados: ${dup}`);
console.log(failures ? `\n${failures} comprobaciones fallidas de ${results.length}.` : `\nLas ${results.length} comprobaciones han pasado.`);
mkdirSync(path.join(root, 'rehearsal/results'), { recursive: true });
writeFileSync(path.join(root, 'rehearsal/results', `night-${new Date().toISOString().slice(0, 10)}.json`), JSON.stringify({ fans: fans.length, peak, results, totalVotes: total, duplicates: dup }, null, 2));
process.exit(failures ? 1 : 0);

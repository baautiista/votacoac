#!/usr/bin/env node
// Votación diaria automática (20:00–12:00, hora de Madrid) con el calendario oficial real y un reloj simulado.
// Arranca el Worker de producción en este proceso sobre una base privada (rehearsal/.data/daily-check.sqlite).
//   node rehearsal/daily-check.mjs [--bundle dist/server/index.js]
import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openD1, applyMigrations } from './lib/d1.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const file = path.join(root, 'rehearsal/.data/daily-check.sqlite');
for (const s of ['', '-wal', '-shm']) rmSync(file + s, { force: true });
const DB = openD1(file); const db = DB.sqlite; applyMigrations(db, path.join(root, 'drizzle'));

// Reloj simulado: todo el Worker (ventanas, límites, cachés) usa Date.now.
const realNow = Date.now.bind(Date); let clock = null; Date.now = () => clock ?? realNow();
const at = iso => { clock = Date.parse(iso); };

const env = { DB, ADMIN_EMAIL: 'admin@ensayo.votacoac.test', BOOTSTRAP_OWNER_EMAIL: 'admin@ensayo.votacoac.test' };
const app = (await import(pathToFileURL(path.resolve(arg('bundle', 'dist/server/index.js'))).href)).default;
const H = { origin: 'https://vota.example.test', 'content-type': 'application/json', 'x-requested-with': 'VotaCOAC' };
let ipSeq = 1;
async function call(p, { method = 'GET', cookie, body, headers = {} } = {}) {
  const r = await app.fetch(new Request('https://vota.example.test' + p, { method, headers: { ...(method === 'GET' ? {} : H), 'cf-connecting-ip': '10.9.0.' + (ipSeq % 250), ...(cookie ? { cookie } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {} });
  const t = await r.text(); let data; try { data = JSON.parse(t); } catch { data = t; }
  return { status: r.status, data, cookie: r.headers.get('set-cookie')?.split(';')[0] };
}
let failures = 0, total = 0; const check = (ok, label, detail = '') => { total++; if (!ok) failures++; console.log(`${ok ? '✓' : '✗'} ${label}${detail ? ' · ' + detail : ''}`); };
const register = async (email, extra = {}) => { ipSeq++; const r = await call('/api/auth/register', { method: 'POST', body: { email, name: email.split('@')[0], password: 'Ensayo-VotaCOAC-2027' }, headers: extra }); return r.cookie; };
const vote = (cookie, performanceId, type = 'apto') => call('/api/votes', { method: 'POST', cookie, body: { performanceId, type, score: 1, ...(type === 'advanced' ? {} : {}) } });
const act = async (cookie, action, extra = {}) => { const cur = await call('/api/admin/live', { cookie }); return call('/api/admin/live', { method: 'POST', cookie, body: { action, revision: cur.data.revision, ...extra } }); };
const ok = r => r.status === 200 || r.status === 201;
const votes = () => db.prepare('SELECT COUNT(*) n FROM votes').get().n;

at('2027-01-02T03:00:00Z');
const owner = await register(env.ADMIN_EMAIL, { 'oai-authenticated-user-email': env.BOOTSTRAP_OWNER_EMAIL });
const fans = []; for (let i = 0; i < 4; i++) fans.push(await register(`fan${i}@ensayo.votacoac.test`));
let st = await call('/api/state'); const catalog = st.data.catalog;
const sessions = catalog.sessions.filter(s => s.performances.length);
check(catalog.groups.length === 120 && sessions.length === 14, 'calendario oficial real', `${catalog.groups.length} agrupaciones · ${sessions.length} sesiones · ${sessions[0].date} → ${sessions.at(-1).date}`);
const s1 = sessions[0], s2 = sessions[1], last = sessions.at(-1);
const p1 = s1.performances[0].id, p2 = s2.performances[0].id;

// Hoy (2 de enero): portada en modo concurso con la primera sesión, votación cerrada.
let live = (await call('/api/live')).data;
check(st.data.competition.config.stage === 'durante', 'la portada deja el modo previo al concurso', `stage = ${st.data.competition.config.stage}`);
check(live.daily?.enabled && live.daily.session?.id === s1.id && !live.daily.open, 'la portada muestra la primera sesión con su fecha, aún sin votar', `${live.daily?.session?.name} · abre ${live.daily?.opensAt}`);
check(live.daily.opensAt === '2027-01-08T19:00:00.000Z' && live.daily.closesAt === '2027-01-09T11:00:00.000Z', 'ventana de la sesión 1: viernes 8 a las 20:00 hasta sábado 9 a las 12:00 (Madrid)', `${live.daily.opensAt} → ${live.daily.closesAt}`);
check(live.daily.performances.length === s1.performances.length, 'lista completa de agrupaciones del día', `${live.daily.performances.length} actuaciones`);
let r = await vote(fans[0], p1); check(r.status === 423 && !(live.openPerformances || []).length, 'hoy no se puede votar', `${r.status} · ${r.data.error || r.data.message || ''}`);

at('2027-01-08T18:59:59Z'); r = await vote(fans[0], p1); check(r.status === 423, '19:59:59 del viernes 8: todavía cerrada', String(r.status));
at('2027-01-08T19:00:00Z'); r = await vote(fans[0], p1); check(ok(r), '20:00:00 del viernes 8: se abre sola, sin pulsar INICIAR', String(r.status));
live = (await call('/api/live')).data;
check(live.daily.open && live.openPerformances.length === s1.performances.length && live.openPerformances.includes(p1), 'la web muestra la votación abierta para toda la sesión 1', `${live.openPerformances.length} abiertas`);
check(!live.contest.started, 'sin necesidad de iniciar el concurso manualmente', `started = ${live.contest.started}`);
r = await vote(fans[0], p2); check(r.status === 423, 'las agrupaciones de la sesión 2 aún no se pueden votar', String(r.status));
r = await vote(fans[1], s1.performances.at(-1).id, 'advanced'); check(r.status !== 423, 'el modo jurado no aparece como cerrado (aquí pide los apartados)', `${r.status} ${r.data.code || ''}`);

at('2027-01-09T10:59:59Z'); r = await vote(fans[0], p1);
check(ok(r) && db.prepare('SELECT COUNT(*) n FROM votes WHERE performance_id=? AND voting_type=?').get(p1, 'Apto/No Apto').n === 1, '11:59:59 del sábado: sigue abierta y repetir actualiza el mismo voto', String(r.status));
at('2027-01-09T11:00:00Z'); r = await vote(fans[2], p1); check(r.status === 423, '12:00 del sábado: la sesión 1 se cierra sola', String(r.status));
live = (await call('/api/live')).data;
check(live.daily.session?.id === s2.id && !live.daily.open && live.daily.opensAt === '2027-01-09T19:00:00.000Z', 'la portada pasa sola a la sesión 2, que abre a las 20:00', `${live.daily.session?.name}`);
at('2027-01-09T19:00:00Z'); r = await vote(fans[2], p2); check(ok(r), '20:00 del sábado 9: abre la sesión 2', String(r.status));
r = await vote(fans[3], p1); check(r.status === 423, 'la sesión 1 sigue cerrada', String(r.status));

// Desactivar desde el panel cierra al instante; reactivar vuelve a abrir. Los votos guardados no cambian.
const before = votes();
r = await act(owner, 'daily', { enabled: false }); check(r.status === 200, 'el panel desactiva la votación diaria', String(r.status));
r = await vote(fans[3], p2); live = (await call('/api/live')).data;
check(r.status === 423 && !live.openPerformances.length && !live.daily.open, 'desactivada: se cierra al momento para todos', `${r.status} · ${live.openPerformances.length} abiertas`);
st = await call('/api/state'); check(st.data.competition.config.stage !== 'durante' || st.data.live?.contest?.started, 'desactivada y sin INICIAR, la portada vuelve al modo previo', `stage = ${st.data.competition.config.stage}`);
r = await act(owner, 'daily', { enabled: true }); r = await vote(fans[3], p2); check(ok(r), 'reactivada: vuelve a abrir la sesión del día', String(r.status));
check(votes() === before + 1, 'desactivar y reactivar no toca los votos guardados', `${before} → ${votes()}`);

// Bajas: una agrupación retirada no se puede votar.
const p2b = s2.performances[1].id, gB = s2.performances[1].groupId;
r = await act(owner, 'withdraw', { performanceId: p2b }); check(r.status === 200, 'el panel marca una baja en la sesión del día', `${r.status} ${r.data.error || ''}`);
r = await vote(fans[0], p2b); live = (await call('/api/live')).data;
check(r.status === 423 && !live.openPerformances.includes(p2b) && !live.daily.performances.includes(p2b), 'la baja no se puede votar y desaparece de la portada', String(r.status));
r = await vote(fans[0], 'aguja_' + gB, 'aguja'); check(r.status === 423, 'la baja tampoco recibe votos de Aguja de Oro', `${r.status} ${r.data.code || ''}`);

// Última sesión y cambio de horario en marzo no aplica (todo en invierno), pero se comprueba la final.
const lastW = live.daily && (await (async () => { at(new Date(Date.parse(last.performances[0].actTime) - 3600000).toISOString()); return (await call('/api/live')).data.daily; })());
check(lastW.session?.id === last.id && /T19:00:00.000Z$/.test(lastW.opensAt), 'la última sesión también abre a las 20:00 de su día', `${last.name} · ${lastW.opensAt}`);

// Cartones de bingo: se crean y no cambian con los cambios de la votación diaria.
db.prepare('INSERT INTO bingo_cards(id,user_id,edition_id,session_id,cells,marked,created_at,updated_at) SELECT ?,id,?,?,?,?,?,? FROM users LIMIT 1').run('bc1', catalog.edition.id, s1.id, '[]', '{"claimed":[],"validated":[],"reviews":{}}', 1, 1);
await act(owner, 'daily', { enabled: false }); await act(owner, 'daily', { enabled: true });
check(db.prepare("SELECT updated_at FROM bingo_cards WHERE id='bc1'").get()?.updated_at === 1, 'los cartones de bingo no se tocan');
const dup = db.prepare('SELECT COUNT(*) n FROM (SELECT user_id,performance_id,voting_type FROM votes GROUP BY 1,2,3 HAVING COUNT(*)>1)').get().n;
check(dup === 0, 'ningún voto duplicado', `${votes()} votos`);

db.close();
console.log(failures ? `\n${failures} de ${total} comprobaciones fallidas.` : `\nLas ${total} comprobaciones han pasado.`);
process.exit(failures ? 1 : 0);

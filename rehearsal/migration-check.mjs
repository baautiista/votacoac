#!/usr/bin/env node
// Upgrade and rollback rehearsal of the database, offline:
//  1. builds a database at the production schema (migrations up to --from), with the catalogue and
//     settings copied from the public site (a saved /api/state answer) and some personal records;
//  2. applies the remaining migrations, as the hosting does before starting the new Worker;
//  3. checks the new Worker on that database (votes closed, live view, catalogue kept);
//  4. checks that the PREVIOUS Worker still runs on the migrated database (rollback path).
//   node rehearsal/migration-check.mjs --state prod-state.json --new dist/server/index.js --old old/dist/server/index.js [--from 0002]
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openD1 } from './lib/d1.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const prod = JSON.parse(readFileSync(arg('state'), 'utf8'));
const from = arg('from', '0002'); const file = path.join(root, 'rehearsal/.data/migration-check.sqlite');
for (const s of ['', '-wal', '-shm']) rmSync(file + s, { force: true });
let failures = 0; const check = (ok, label, detail = '') => { if (!ok) failures++; console.log(`${ok ? '✓' : '✗'} ${label}${detail ? ' · ' + detail : ''}`); };
const dir = path.join(root, 'drizzle'); const all = readdirSync(dir).filter(n => n.endsWith('.sql')).sort();
const DB = openD1(file); const db = DB.sqlite;
for (const name of all.filter(n => n.slice(0, 4) <= from)) db.exec(readFileSync(path.join(dir, name), 'utf8'));
// Production-like content: the published catalogue (with its extra fields), module settings and personal records.
db.prepare("INSERT INTO settings(key,value,updated_at) VALUES('catalog',?,?)").run(JSON.stringify(prod.catalog), Date.now());
db.prepare('INSERT INTO module_settings(edition_id,config,revision,updated_at) VALUES(?,?,?,?)').run(prod.catalog.edition.id, JSON.stringify(prod.competition.config), 3, Date.now());
const g = prod.catalog.groups; const now = Date.now();
db.prepare("INSERT INTO users(id,email,name,password_hash,recovery_hash,role,created_at) VALUES('u1','fan@ensayo.test','Fan','x','y','user',?)").run(now);
db.prepare('INSERT INTO favorites(user_id,group_id,edition_id) VALUES(?,?,?)').run('u1', g[0].id, prod.catalog.edition.id);
db.prepare('INSERT INTO phase_forecasts(id,user_id,edition_id,phase,selection,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run('f1', 'u1', prod.catalog.edition.id, 'top5', JSON.stringify({ Coro: g.filter(x => x.category === 'Coro').slice(0, 5).map(x => x.id), Comparsa: [], Chirigota: [], Cuarteto: [] }), now, now);
const pending = all.filter(n => n.slice(0, 4) > from);
db.exec('BEGIN'); try { for (const name of pending) db.exec(readFileSync(path.join(dir, name), 'utf8')); db.exec('COMMIT'); check(true, 'migraciones pendientes aplicadas sobre una base con datos', pending.join(', ')); } catch (e) { db.exec('ROLLBACK'); check(false, 'migraciones pendientes', e.message); }
check(db.prepare("SELECT COUNT(*) n FROM favorites").get().n === 1 && db.prepare("SELECT COUNT(*) n FROM phase_forecasts").get().n === 1, 'favoritos y pronósticos intactos tras migrar');

const env = { DB, ADMIN_EMAIL: 'admin@ensayo.votacoac.test', BOOTSTRAP_OWNER_EMAIL: 'admin@ensayo.votacoac.test' };
async function call(app, p, init = {}) { const r = await app.fetch(new Request('https://vota.example.test' + p, init), env, { waitUntil() {} }); const t = await r.text(); try { return { status: r.status, data: JSON.parse(t) }; } catch { return { status: r.status, data: t }; } }
const fresh = (await import(pathToFileURL(path.resolve(arg('new', 'dist/server/index.js'))).href + '?new')).default;
let s = await call(fresh, '/api/state');
check(s.status === 200, 'la versión nueva arranca sobre la base migrada');
check(s.data.catalog?.groups?.length === prod.catalog.groups.length, 'conserva el catálogo publicado hasta que se cargue el nuevo', `${s.data.catalog?.groups?.length} agrupaciones`);
check(s.data.competition?.config?.stage === 'antes', 'el público ve el modo previo aunque la base guarde «durante»', `stage visible = ${s.data.competition?.config?.stage}`);
const live = await call(fresh, '/api/live');
check(live.status === 200 && live.data.contest?.started === false && !(live.data.openPerformances || []).length, 'VOTACIONES CERRADAS tras desplegar', `started = ${live.data.contest?.started}`);
const health = await call(fresh, '/api/health'); check(health.status === 200, 'salud', `esquema ${health.data.schema}`);
if (arg('old')) {
  const old = (await import(pathToFileURL(path.resolve(arg('old'))).href + '?old')).default;
  const o = await call(old, '/api/state');
  check(o.status === 200 && o.data.catalog?.groups?.length === prod.catalog.groups.length, 'VUELTA ATRÁS: la versión anterior sigue funcionando con la base ya migrada');
}
db.close();
console.log(failures ? `\n${failures} comprobaciones fallidas.` : '\nMigración y vuelta atrás comprobadas.');
process.exit(failures ? 1 : 0);

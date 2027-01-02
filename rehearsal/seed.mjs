#!/usr/bin/env node
// Creates (or recreates) the private rehearsal database: same migrations as production, the
// COAC 2027 participant list marked as ENSAYO, a rehearsal schedule and N fictitious fans with
// ready-made sessions. Nothing here reads from or writes to the public site.
//   node rehearsal/seed.mjs [--users 10000] [--db rehearsal/.data/ensayo.sqlite] [--start-in-minutes 0]
import path from 'node:path';
import { rmSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { webcrypto as crypto } from 'node:crypto';
import { openD1, applyMigrations } from './lib/d1.mjs';
import { rehearsalCatalog } from './lib/schedule.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const users = Number(arg('users', 10000));
const dbFile = path.resolve(arg('db', path.join(root, 'rehearsal/.data/ensayo.sqlite')));
const startInMinutes = Number(arg('start-in-minutes', 0));
if (!dbFile.includes(`${path.sep}rehearsal${path.sep}`)) { console.error('La base de ensayo debe estar dentro de rehearsal/.'); process.exit(1); }

for (const suffix of ['', '-wal', '-shm']) rmSync(dbFile + suffix, { force: true });
const DB = openD1(dbFile); const db = DB.sqlite;
console.log('Migraciones aplicadas:', applyMigrations(db, path.join(root, 'drizzle')).join(', '));

const base = JSON.parse(readFileSync(path.join(root, 'src/lib/catalogue-2027.json'), 'utf8'));
const catalog = rehearsalCatalog(base, Date.now() + startInMinutes * 60000);
db.prepare("INSERT INTO settings(key,value,updated_at) VALUES('catalog',?,?)").run(JSON.stringify(catalog), Date.now());

const b64url = bytes => Buffer.from(bytes).toString('base64url');
const sha256 = async v => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))).toString('hex');
// One real PBKDF2 hash shared by every fictitious fan, so a few of them can also log in normally.
const password = 'Ensayo-VotaCOAC-2027';
const salt = b64url(crypto.getRandomValues(new Uint8Array(16)));
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
const hash = `pbkdf2-sha256$100000$${salt}$${Buffer.from(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100000 }, key, 256)).toString('hex')}`;

const tokens = []; const now = Date.now();
const insertUser = db.prepare('INSERT INTO users(id,email,name,password_hash,recovery_hash,role,created_at) VALUES(?,?,?,?,?,?,?)');
const insertSession = db.prepare('INSERT INTO auth_sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)');
db.exec('BEGIN');
for (let i = 0; i < users; i++) {
  const id = crypto.randomUUID(); const session = b64url(crypto.getRandomValues(new Uint8Array(32)));
  insertUser.run(id, `aficion${i}@ensayo.votacoac.test`, `Afición ensayo ${i}`, hash, await sha256(id + ':unused'), 'user', now);
  insertSession.run(await sha256(session), id, now + 30 * 86400000, now);
  tokens.push({ id, cookie: `__Host-votacoac_session=${session}` });
}
db.exec('COMMIT');
mkdirSync(path.dirname(dbFile), { recursive: true });
writeFileSync(path.join(path.dirname(dbFile), 'fans.json'), JSON.stringify({ password, fans: tokens }));
console.log(`Ensayo listo: ${catalog.groups.length} agrupaciones, ${catalog.sessions.length} sesiones, ${users} aficionados ficticios.`);
console.log(`Base: ${path.relative(root, dbFile)} · sesiones de aficionados en ${path.relative(root, path.join(path.dirname(dbFile), 'fans.json'))}`);
db.close();

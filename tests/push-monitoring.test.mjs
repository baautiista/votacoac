import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';
import { b64u, encryptPayload, vapidHeader, notify, pump, announceToPush } from '../server/notifications.mjs';
import { journeyBounds } from '../server/monitoring.mjs';
import demoCatalog from '../src/lib/demo-catalog.json' with { type: 'json' };

const enc = new TextEncoder(), dec = new TextDecoder();
async function vapidKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey); const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return { VAPID_PUBLIC_KEY: b64u.encode(raw), VAPID_PRIVATE_KEY: jwk.d, VAPID_SUBJECT: 'mailto:test@example.test', verifyKey: pair.publicKey };
}
/** Un «navegador» de prueba: genera las claves de suscripción y sabe descifrar lo que recibe (RFC 8291). */
async function browser(endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`) {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)); const auth = crypto.getRandomValues(new Uint8Array(16));
  const hkdf = async (salt, ikm, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));
  const join = (...p) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
  return {
    subscription: { endpoint, keys: { p256dh: b64u.encode(publicRaw), auth: b64u.encode(auth) } },
    async decrypt(body) {
      const salt = body.slice(0, 16); const idlen = body[20]; const asPublic = body.slice(21, 21 + idlen); const cipher = body.slice(21 + idlen);
      const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, pair.privateKey, 256));
      const ikm = await hkdf(auth, shared, join(enc.encode('WebPush: info\0'), publicRaw, asPublic), 32);
      const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16), nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
      const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), cipher));
      assert.equal(plain[plain.length - 1], 2, 'último registro marcado con 0x02'); return JSON.parse(dec.decode(plain.slice(0, -1)));
    },
  };
}
function fakePushService(statusFor = () => 201) {
  const calls = []; const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), headers: init.headers, body: new Uint8Array(init.body) }); return new Response(null, { status: statusFor(String(url)) }); };
  return { calls, restore() { globalThis.fetch = original; } };
}
// Ensayo aislado del directo: edición no demo, horarios alrededor de «ahora», votación abierta desde el panel del directo.
function rehearsalCatalog() {
  const catalog = structuredClone(demoCatalog); catalog.edition = { ...catalog.edition, id: 'ensayo-avisos', demo: false, notice: '' }; const base = Date.now() - 60 * 60000;
  catalog.sessions.forEach((s, si) => s.performances.forEach((p, i) => { p.actTime = new Date(base + si * 86400000 + i * 40 * 60000).toISOString(); })); return catalog;
}
async function live(f, cookie, action, extra = {}) { const current = await f.call('/api/admin/live', 'GET', undefined, cookie); const r = await f.call('/api/admin/live', 'POST', { action, revision: current.data.revision, ...extra }, cookie); assert.equal(r.status, 200, `${action}: ${JSON.stringify(r.data)}`); return r; }
async function onStage(f, cookie, performances = 2) { await live(f, cookie, 'start_contest', { confirm: 'INICIAR COAC 2027' }); await live(f, cookie, 'start_session', { sessionId: 'demo-sesion-1' }); for (let i = 0; i < performances; i++) await live(f, cookie, 'next'); }
async function admin(f) { const r = await f.call('/api/auth/register', 'POST', { email: 'admin@example.test', name: 'Administración', password: 'A-long-test-password-52' }, null, { 'oai-authenticated-user-email': 'owner@example.test' }); assert.equal(r.status, 201); return r; }

test('push: cifrado RFC 8291 y firma VAPID verificables', async () => {
  const keys = await vapidKeys(); const b = await browser();
  const body = await encryptPayload({ p256dh: b.subscription.keys.p256dh, auth: b.subscription.keys.auth }, JSON.stringify({ title: 'Hola', body: 'Carnaval' }));
  assert.deepEqual(await b.decrypt(body), { title: 'Hola', body: 'Carnaval' });
  const header = await vapidHeader(keys, b.subscription.endpoint); const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header);
  assert.equal(k, keys.VAPID_PUBLIC_KEY); const [h, c, s] = jwt.split('.');
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, keys.verifyKey, b64u.decode(s), enc.encode(`${h}.${c}`)));
  const claims = JSON.parse(dec.decode(b64u.decode(c))); assert.equal(claims.aud, 'https://fcm.googleapis.com'); assert.ok(claims.exp > Date.now() / 1000);
});

test('push: alta, preferencias, servicios admitidos, prueba y baja', async () => {
  const f = setup(); const b = await browser();
  assert.equal((await f.call('/api/push/config')).data.enabled, false);
  assert.equal((await f.call('/api/push/subscription', 'PUT', { subscription: b.subscription })).status, 503, 'sin claves VAPID no se aceptan altas');
  Object.assign(f.env, await vapidKeys());
  const config = await f.call('/api/push/config'); assert.equal(config.data.enabled, true); assert.equal(config.data.kinds.length, 9);
  const evil = await browser('https://169.254.169.254/latest'); assert.equal((await f.call('/api/push/subscription', 'PUT', { subscription: evil.subscription })).status, 400, 'no se puede usar el Worker para llamar a cualquier dirección');
  const put = await f.call('/api/push/subscription', 'PUT', { subscription: b.subscription, prefs: { performance_start: true, session_start: false } }); assert.equal(put.status, 200);
  assert.equal(put.data.prefs.performance_start, true); assert.equal(put.data.prefs.session_start, false); assert.equal(put.data.prefs.official_result, true);
  await f.call('/api/push/subscription', 'PUT', { subscription: b.subscription, prefs: { performance_start: false } });
  assert.equal(f.DB.sqlite.prepare('SELECT COUNT(*) n FROM push_subscriptions').get().n, 1, 'repetir el alta no duplica el dispositivo');
  const read = await f.call('/api/push/subscription', 'POST', { endpoint: b.subscription.endpoint }); assert.equal(read.data.subscribed, true); assert.equal(read.data.prefs.performance_start, false);
  const service = fakePushService();
  try { const t = await f.call('/api/push/test', 'POST', { endpoint: b.subscription.endpoint }); assert.equal(t.status, 200); assert.equal(service.calls.length, 1); assert.equal((await b.decrypt(service.calls[0].body)).tag, 'test'); assert.equal(service.calls[0].headers['Content-Encoding'], 'aes128gcm'); }
  finally { service.restore(); }
  assert.equal((await f.call('/api/push/subscription', 'DELETE', { endpoint: b.subscription.endpoint })).status, 200);
  assert.equal(f.DB.sqlite.prepare('SELECT COUNT(*) n FROM push_subscriptions').get().n, 0);
  f.DB.sqlite.close();
});

test('push: cola sin duplicados, lotes concurrentes, favoritas, caducadas y freno de excesos', async () => {
  const f = setup(); Object.assign(f.env, await vapidKeys(), { PUSH_BATCH: '3' });
  const fan = await f.register('fan@example.test'); const other = await f.register('otra@example.test');
  await f.call('/api/favorites', 'PUT', { groupId: 'demo-brujula', favorite: true }, fan.cookie);
  const browsers = [];
  for (let i = 0; i < 7; i++) { const b = await browser(); browsers.push(b); await f.call('/api/push/subscription', 'PUT', { subscription: b.subscription, prefs: { performance_start: i !== 6 } }, i === 0 ? fan.cookie : i === 1 ? other.cookie : undefined); }
  const service = fakePushService(url => url === browsers[5].subscription.endpoint ? 410 : 201);
  try {
    assert.equal((await notify(f.DB, f.env, 'performance_start', { title: 'Ahora en escena', body: 'x' }, { dedupeKey: 'perf:demo-p2' })).queued, true);
    assert.equal((await notify(f.DB, f.env, 'performance_start', { title: 'Ahora en escena', body: 'x' }, { dedupeKey: 'perf:demo-p2' })).status, 'duplicate');
    for (let i = 0; i < 4; i++) await Promise.all([pump(f.DB, f.env), pump(f.DB, f.env), pump(f.DB, f.env)]);
    const endpoints = service.calls.map(c => c.url);
    assert.equal(endpoints.length, 6, 'seis dispositivos con la preferencia activa'); assert.equal(new Set(endpoints).size, 6, 'nadie recibe el mismo aviso dos veces');
    assert.ok(!endpoints.includes(browsers[6].subscription.endpoint), 'se respetan las preferencias');
    assert.equal(f.DB.sqlite.prepare('SELECT COUNT(*) n FROM push_subscriptions WHERE endpoint=?').get(browsers[5].subscription.endpoint).n, 0, 'las suscripciones caducadas (410) se borran');
    const job = f.DB.sqlite.prepare("SELECT * FROM notification_log WHERE dedupe_key='perf:demo-p2'").get(); assert.equal(job.status, 'done'); assert.equal(job.sent, 5); assert.equal(job.failed, 1);
    service.calls.length = 0;
    await announceToPush(f.DB, f.env, demoCatalog, 'performance_start', { performanceId: 'demo-p1', sessionId: 'demo-sesion-1' });
    for (let i = 0; i < 6; i++) await pump(f.DB, f.env);
    const kinds = f.DB.sqlite.prepare("SELECT dedupe_key,kind,target FROM notification_log WHERE dedupe_key LIKE 'coac-2027-demo:%' ORDER BY id").all();
    assert.deepEqual(kinds.map(k => k.dedupe_key), ['coac-2027-demo:performance_start:demo-p1', 'coac-2027-demo:favorite_now:demo-p1', 'coac-2027-demo:favorite_soon:demo-p2']);
    const favoriteCalls = []; for (const call of service.calls) { const owner = browsers.find(b => b.subscription.endpoint === call.url); const msg = await owner.decrypt(call.body); if (msg.title.includes('a continuación')) favoriteCalls.push(call.url); }
    assert.deepEqual(favoriteCalls, [browsers[0].subscription.endpoint], 'el aviso de favorita solo llega a quien la sigue');
    for (let i = 0; i < 8; i++) await notify(f.DB, f.env, 'voting_open', { title: `Votación ${i}` }, { dedupeKey: `v${i}` });
    const statuses = f.DB.sqlite.prepare("SELECT status FROM notification_log WHERE kind='voting_open' ORDER BY id").all().map(r => r.status);
    assert.equal(statuses.filter(s => s === 'skipped').length, 2, 'como máximo seis avisos automáticos del mismo tipo por hora');
  } finally { service.restore(); }
  f.DB.sqlite.close();
});

test('push: el fallo oficial publicado genera un único aviso', async () => {
  const f = setup(); Object.assign(f.env, await vapidKeys()); const owner = await admin(f);
  const publish = () => f.call('/api/admin/results', 'PUT', { phase: 'semifinales', category: 'Comparsa', source: 'https://official.example.test/results', reason: 'Publicación verificada de prueba', confirmed: true, results: [{ groupId: 'demo-brujula', position: null }] }, owner.cookie);
  assert.equal((await publish()).status, 200); assert.equal((await publish()).status, 200);
  const rows = f.DB.sqlite.prepare("SELECT kind,payload FROM notification_log WHERE kind='official_result'").all(); assert.equal(rows.length, 1); assert.match(JSON.parse(rows[0].payload).title, /semifinales · Comparsa/);
  f.DB.sqlite.close();
});

test('seguimiento: solo administración, recuentos, presencia, incidencias, copia y errores', async () => {
  const f = setup(rehearsalCatalog()); const owner = await admin(f); const fan = await f.register(); await onStage(f, owner.cookie);
  assert.equal((await f.call('/api/admin/monitor')).status, 401); assert.equal((await f.call('/api/admin/monitor', 'GET', undefined, fan.cookie)).status, 403);
  assert.equal((await f.call('/api/admin/backup', 'GET', undefined, fan.cookie)).status, 403);
  const details = { presentation: 9, pasodobles1: 8, pasodobles2: 7, cuples1: 6, cuples2: 5, estribillos1: 4, estribillos2: 3, popurri: 9, tipo: 7, impresionGeneral: 3 };
  assert.equal((await f.call('/api/votes', 'POST', { performanceId: 'demo-p2', type: 'apto', score: 1 }, fan.cookie)).status, 201);
  assert.equal((await f.call('/api/votes', 'POST', { performanceId: 'demo-p2', type: 'advanced', details }, fan.cookie)).status, 201);
  for (const visitor of ['visitante-aaaaaaaaaaaa', 'visitante-bbbbbbbbbbbb', 'visitante-aaaaaaaaaaaa']) assert.equal((await f.call('/api/presence', 'POST', { visitor })).status, 200);
  assert.equal((await f.call('/api/presence', 'POST', { visitor: 'x' })).status, 400);
  const m = await f.call('/api/admin/monitor', 'GET', undefined, owner.cookie); assert.equal(m.status, 200);
  assert.equal(m.data.counts.usersTotal, 2); assert.equal(m.data.counts.votesTotal, 2); assert.equal(m.data.counts.votesDay, 2); assert.equal(m.data.counts.online, 2); assert.equal(m.data.counts.participantsDay, 1);
  assert.deepEqual(m.data.participation.map(p => [p.groupId, p.votes, p.apto, p.advanced]), [['demo-brujula', 2, 1, 1]]);
  assert.equal(m.data.live.status, 'live'); assert.equal(m.data.live.currentPerformanceId, 'demo-p2'); assert.ok(m.data.log.some(e => e.type === 'live'), 'el registro incluye las acciones del directo');
  assert.equal(m.data.timeline.reduce((s, b) => s + b.votes, 0), 2); assert.equal(m.data.timeline.length, 1, 'votos del mismo cuarto de hora en una sola barra'); assert.equal(m.data.services.database.ok, true); assert.equal(m.data.services.push.configured, false);
  assert.ok(m.data.alerts.some(a => a.title.includes('Avisos push'))); assert.ok(m.data.alerts.some(a => a.title.includes('copia')));
  const created = await f.call('/api/admin/incidents', 'POST', { severity: 'critical', title: 'Se cae la retransmisión', detail: 'Retraso de 20 minutos', sessionId: 'demo-sesion-1' }, owner.cookie); assert.equal(created.status, 201);
  let log = (await f.call('/api/admin/monitor', 'GET', undefined, owner.cookie)).data; assert.ok(log.alerts.some(a => a.title.includes('incidencia'))); assert.ok(log.log.some(e => e.type === 'incident' && e.title === 'Se cae la retransmisión'));
  assert.equal((await f.call('/api/admin/incidents', 'PATCH', { id: created.data.id, status: 'resolved' }, owner.cookie)).status, 200);
  log = (await f.call('/api/admin/monitor', 'GET', undefined, owner.cookie)).data; assert.ok(!log.alerts.some(a => a.title.includes('incidencia')));
  const backup = await f.call('/api/admin/backup', 'GET', undefined, owner.cookie); assert.equal(backup.status, 200); assert.match(backup.headers.get('content-disposition'), /attachment/);
  assert.equal(backup.data.votes.length, 2); const text = JSON.stringify(backup.data); assert.ok(!text.includes('fan@example.test') && !text.includes('password_hash'), 'la copia no incluye emails ni contraseñas');
  log = (await f.call('/api/admin/monitor', 'GET', undefined, owner.cookie)).data; assert.equal(log.backup.votes, 2); assert.ok(!log.alerts.some(a => a.title.includes('copia'))); assert.ok(log.log.some(e => e.type === 'admin' && e.title === 'backup.export'));
  const social = await f.call('/api/admin/social/data', 'GET', undefined, owner.cookie); assert.equal(social.status, 200);
  assert.equal(social.data.sections.find(s => s.groupId === 'demo-brujula' && s.section === 'pasodobles1').average, 8);
  // Un error inesperado queda registrado para el panel sin exponer detalles al público.
  const prepare = f.DB.prepare.bind(f.DB); f.DB.prepare = sql => { if (/FROM favorites WHERE user_id/.test(sql)) throw new Error('no such table: favorites'); return prepare(sql); };
  const broken = await f.call('/api/state', 'GET', undefined, fan.cookie); f.DB.prepare = prepare; assert.equal(broken.status, 500); assert.equal(broken.data.code, 'server_error');
  const errors = (await f.call('/api/admin/monitor', 'GET', undefined, owner.cookie)).data.errors; assert.equal(errors[0].path, '/api/state'); assert.match(errors[0].detail, /no such table/);
  f.DB.sqlite.close();
});

test('seguimiento: la jornada va de 10:00 a 10:00 en hora de Cádiz', () => {
  const j = journeyBounds('2027-01-25'); assert.equal(new Date(j.start).toISOString(), '2027-01-25T09:00:00.000Z'); assert.equal(j.end - j.start, 86400000);
  assert.equal(journeyBounds('', Date.parse('2027-01-26T01:30:00Z')).day, '2027-01-25', 'la madrugada cuenta en la noche anterior');
  const summer = journeyBounds('2027-06-01'); assert.equal(new Date(summer.start).toISOString(), '2027-06-01T08:00:00.000Z');
});

test('directo → avisos: cada paso del panel del directo encola su aviso una sola vez', async () => {
  const f = setup(rehearsalCatalog()); Object.assign(f.env, await vapidKeys()); const owner = await admin(f);
  const b = await browser(); await f.call('/api/push/subscription', 'PUT', { subscription: b.subscription, prefs: { performance_start: true, voting_open: true } });
  const service = fakePushService();
  try {
    await onStage(f, owner.cookie, 1);
    const keys = f.DB.sqlite.prepare("SELECT dedupe_key FROM notification_log ORDER BY id").all().map(r => r.dedupe_key);
    for (const key of ['ensayo-avisos:contest_start', 'ensayo-avisos:session:demo-sesion-1', 'ensayo-avisos:performance_start:demo-p1']) assert.ok(keys.includes(key), `falta ${key} en ${keys}`);
    assert.equal(new Set(keys).size, keys.length);
    for (let i = 0; i < 10; i++) await pump(f.DB, f.env);
    const titles = []; for (const call of service.calls) titles.push((await b.decrypt(call.body)).title);
    assert.ok(titles.some(t => t.startsWith('Ahora en escena')), titles.join(' | ')); assert.equal(new Set(titles).size, titles.length, 'sin avisos repetidos');
  } finally { service.restore(); }
  f.DB.sqlite.close();
});

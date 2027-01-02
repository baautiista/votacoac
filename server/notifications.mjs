// Avisos push (Web Push con VAPID, RFC 8291 + RFC 8292) sin dependencias externas.
// Los avisos se encolan en notification_log y se envían en lotes pequeños para respetar
// el límite de subpeticiones del Worker. Un mismo aviso (dedupe_key) solo se envía una vez.
import { fail, clean, json, bodyOf } from './http.mjs';
import { sha256 } from './crypto.mjs';

export const NOTIFICATION_KINDS = {
  session_start: { label: 'Comienza una sesión', default: true },
  favorite_soon: { label: 'Va a actuar una de tus favoritas', default: true },
  performance_start: { label: 'Empieza cada actuación', default: false },
  voting_open: { label: 'Se abre una votación', default: false },
  session_end: { label: 'Termina la sesión', default: false },
  ranking_published: { label: 'Se publica una clasificación', default: true },
  official_result: { label: 'Se conoce un fallo oficial', default: true },
  phase_start: { label: 'Comienza una nueva fase', default: true },
  forecast_open: { label: 'Se abren los pronósticos', default: true },
};
const KINDS = Object.keys(NOTIFICATION_KINDS);
export const defaultPrefs = () => Object.fromEntries(KINDS.map(k => [k, NOTIFICATION_KINDS[k].default]));
// Solo se aceptan servicios push reales de los navegadores: evita usar el Worker para llamar a direcciones arbitrarias.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /^[a-z0-9.-]+\.push\.apple\.com$/, /^[a-z0-9.-]+\.notify\.windows\.com$/, /^android\.googleapis\.com$/];
const BATCH = 30;

const enc = new TextEncoder();
export const b64u = {
  encode(bytes) { let s = ''; for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b); return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, ''); },
  decode(text) { const s = String(text).replaceAll('-', '+').replaceAll('_', '/'); const bin = atob(s + '='.repeat((4 - s.length % 4) % 4)); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; },
};
const concat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

export function pushConfigured(env) { return !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY); }

/** Cifra el contenido para una suscripción (aes128gcm, RFC 8291). */
export async function encryptPayload(subscription, payload, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const uaPublic = b64u.decode(subscription.p256dh); const authSecret = b64u.decode(subscription.auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) fail(400, 'Suscripción push no válida.');
  const local = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256));
  const ikm = await hkdf(authSecret, shared, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(enc.encode(payload), new Uint8Array([2]))));
  const header = new Uint8Array(21); header.set(salt, 0); new DataView(header.buffer).setUint32(16, 4096); header[20] = 65;
  return concat(header, asPublic, cipher);
}

async function vapidKey(env) {
  const pub = b64u.decode(env.VAPID_PUBLIC_KEY);
  if (pub.length !== 65) throw new Error('VAPID_PUBLIC_KEY no válida');
  return crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: b64u.encode(pub.slice(1, 33)), y: b64u.encode(pub.slice(33, 65)), d: env.VAPID_PRIVATE_KEY, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}
export async function vapidHeader(env, endpoint, now = Date.now()) {
  const audience = new URL(endpoint).origin;
  const header = b64u.encode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u.encode(enc.encode(JSON.stringify({ aud: audience, exp: Math.floor(now / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT || 'https://votacoac.es' })));
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await vapidKey(env), enc.encode(`${header}.${claims}`));
  return `vapid t=${header}.${claims}.${b64u.encode(signature)}, k=${env.VAPID_PUBLIC_KEY}`;
}

export async function sendPush(env, subscription, message, { ttl = 3600, topic } = {}) {
  const body = await encryptPayload(subscription, JSON.stringify(message));
  const headers = { Authorization: await vapidHeader(env, subscription.endpoint), TTL: String(ttl), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Urgency: 'high' };
  if (topic) headers.Topic = topic.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
  const response = await fetch(subscription.endpoint, { method: 'POST', headers, body });
  return response.status;
}

function validSubscription(input) {
  const endpoint = typeof input?.endpoint === 'string' ? input.endpoint : '';
  let url; try { url = new URL(endpoint); } catch { fail(400, 'Suscripción push no válida.'); }
  if (url.protocol !== 'https:' || endpoint.length > 1000 || url.username || url.password || !PUSH_HOSTS.some(rule => rule.test(url.hostname))) fail(400, 'Servicio de avisos no admitido.');
  const p256dh = String(input.keys?.p256dh || ''), auth = String(input.keys?.auth || '');
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,40}$/.test(auth)) fail(400, 'Claves de suscripción no válidas.');
  return { endpoint, p256dh, auth };
}
function validPrefs(input) { const prefs = defaultPrefs(); for (const k of KINDS) if (typeof input?.[k] === 'boolean') prefs[k] = input[k]; return prefs; }

/**
 * Encola un aviso. Seguro de llamar siempre: si no hay claves VAPID o ya se envió (misma dedupeKey), no hace nada.
 * target: { groupId } limita el aviso a quienes tienen esa agrupación como favorita (favorite_soon).
 */
export async function notify(db, env, kind, message, { dedupeKey, target = null, actorId = null, ctx = null } = {}) {
  if (!KINDS.includes(kind)) throw new Error('Tipo de aviso desconocido: ' + kind);
  const title = String(message?.title || '').slice(0, 80), body = String(message?.body || '').slice(0, 180);
  if (!title) throw new Error('El aviso necesita un título.');
  const url = typeof message.url === 'string' && message.url.startsWith('/') ? message.url.slice(0, 200) : '/';
  const key = String(dedupeKey || `${kind}:${title}:${body}`).slice(0, 200); const now = Date.now();
  // Freno contra avisos excesivos: como máximo N avisos automáticos de cada tipo por hora (por defecto 6). Los manuales no cuentan.
  const hourly = Number(env.PUSH_HOURLY_MAX || 6);
  const recent = await db.prepare("SELECT COUNT(*) AS n FROM notification_log WHERE kind=? AND created_at>? AND status IN ('queued','sending','done') AND created_by IS NULL").bind(kind, now - 3600000).first();
  const status = !pushConfigured(env) ? 'disabled' : !actorId && recent.n >= hourly ? 'skipped' : 'queued';
  const result = await db.prepare('INSERT OR IGNORE INTO notification_log(dedupe_key,kind,payload,target,status,created_by,created_at) VALUES(?,?,?,?,?,?,?)').bind(key, kind, JSON.stringify({ title, body, url, tag: typeof message.tag === 'string' ? message.tag.slice(0, 60) : kind }), target ? JSON.stringify(target) : null, status, actorId, now).run();
  const queued = result.meta?.changes > 0 && status === 'queued';
  if (queued && ctx?.waitUntil) ctx.waitUntil(pump(db, env).catch(error => console.error('VotaCOAC push pump', String(error?.message || error))));
  return { queued, status: result.meta?.changes > 0 ? status : 'duplicate' };
}

/** Envía el siguiente lote de un aviso pendiente. Varias llamadas a la vez nunca envían el mismo lote dos veces. */
export async function pump(db, env, batch = Number(env.PUSH_BATCH || BATCH)) {
  if (!pushConfigured(env)) return { sent: 0, remaining: 0 };
  const job = await db.prepare("SELECT * FROM notification_log WHERE status IN ('queued','sending') ORDER BY id LIMIT 1").first();
  if (!job) return { sent: 0, remaining: 0 };
  const target = job.target ? JSON.parse(job.target) : null; const pref = `$.${job.kind}`;
  const subs = target?.groupId
    ? (await db.prepare('SELECT s.* FROM push_subscriptions s WHERE s.seq>? AND json_extract(s.prefs,?)=1 AND EXISTS(SELECT 1 FROM favorites f WHERE f.user_id=s.user_id AND f.group_id=?) ORDER BY s.seq LIMIT ?').bind(job.cursor, pref, target.groupId, batch).all()).results
    : (await db.prepare('SELECT * FROM push_subscriptions WHERE seq>? AND json_extract(prefs,?)=1 ORDER BY seq LIMIT ?').bind(job.cursor, pref, batch).all()).results;
  const done = subs.length < batch; const next = subs.length ? subs[subs.length - 1].seq : job.cursor;
  const claim = await db.prepare('UPDATE notification_log SET cursor=?,status=?,finished_at=? WHERE id=? AND cursor=? AND status IN (\'queued\',\'sending\')').bind(next, done ? 'done' : 'sending', done ? Date.now() : null, job.id, job.cursor).run();
  if (!claim.meta?.changes) return { sent: 0, remaining: 1 };
  const message = JSON.parse(job.payload); let sent = 0, failed = 0; const gone = [], flaky = [], ok = [];
  await Promise.all(subs.map(async sub => {
    try {
      const status = await sendPush(env, sub, { ...message, id: job.id }, { topic: job.kind });
      if (status >= 200 && status < 300) { sent++; ok.push(sub.seq); } else if (status === 404 || status === 410) { failed++; gone.push(sub.seq); } else { failed++; flaky.push(sub.seq); }
    } catch { failed++; flaky.push(sub.seq); }
  }));
  const now = Date.now(); const statements = [db.prepare('UPDATE notification_log SET sent=sent+?,failed=failed+? WHERE id=?').bind(sent, failed, job.id)];
  if (gone.length) statements.push(db.prepare(`DELETE FROM push_subscriptions WHERE seq IN (${gone.map(() => '?').join(',')})`).bind(...gone));
  if (flaky.length) statements.push(db.prepare(`UPDATE push_subscriptions SET failures=failures+1 WHERE seq IN (${flaky.map(() => '?').join(',')})`).bind(...flaky), db.prepare('DELETE FROM push_subscriptions WHERE failures>=8'));
  if (ok.length) statements.push(db.prepare(`UPDATE push_subscriptions SET failures=0,last_success_at=? WHERE seq IN (${ok.map(() => '?').join(',')})`).bind(now, ...ok));
  await db.batch(statements);
  const pending = await db.prepare("SELECT COUNT(*) AS n FROM notification_log WHERE status IN ('queued','sending')").first();
  return { sent, failed, remaining: pending.n };
}

/** Rutas públicas de avisos: configuración, alta, preferencias, baja y prueba. */
export async function handlePush(request, env, { db, getUser, throttle, requireAdmin, ctx }) {
  const url = new URL(request.url); const path = url.pathname; const method = request.method;
  if (path === '/api/push/config' && method === 'GET') return json({ enabled: pushConfigured(env), publicKey: env.VAPID_PUBLIC_KEY || null, kinds: Object.entries(NOTIFICATION_KINDS).map(([id, k]) => ({ id, label: k.label, default: k.default })) });
  if (path === '/api/push/subscription' && method === 'PUT') {
    if (!pushConfigured(env)) fail(503, 'Los avisos todavía no están activados en VotaCOAC.', 'push_disabled');
    const input = await bodyOf(request); const sub = validSubscription(input.subscription); const prefs = validPrefs(input.prefs);
    await throttle(db, request, 'push', await sha256(sub.endpoint), 30);
    const user = await getUser(request, db); const now = Date.now();
    await db.prepare('INSERT INTO push_subscriptions(endpoint,p256dh,auth,user_id,prefs,failures,created_at,updated_at) VALUES(?,?,?,?,?,0,?,?) ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh,auth=excluded.auth,user_id=COALESCE(excluded.user_id,push_subscriptions.user_id),prefs=excluded.prefs,failures=0,updated_at=excluded.updated_at').bind(sub.endpoint, sub.p256dh, sub.auth, user?.id ?? null, JSON.stringify(prefs), now, now).run();
    return json({ ok: true, prefs });
  }
  if (path === '/api/push/subscription' && method === 'POST') { // leer preferencias de este dispositivo
    const input = await bodyOf(request); const endpoint = clean(input.endpoint, 1000, 'la suscripción');
    const row = await db.prepare('SELECT prefs FROM push_subscriptions WHERE endpoint=?').bind(endpoint).first();
    return json({ subscribed: !!row, prefs: row ? { ...defaultPrefs(), ...JSON.parse(row.prefs) } : defaultPrefs() });
  }
  if (path === '/api/push/subscription' && method === 'DELETE') {
    const input = await bodyOf(request); const endpoint = clean(input.endpoint, 1000, 'la suscripción');
    await db.prepare('DELETE FROM push_subscriptions WHERE endpoint=?').bind(endpoint).run();
    return json({ ok: true });
  }
  if (path === '/api/push/test' && method === 'POST') {
    if (!pushConfigured(env)) fail(503, 'Los avisos todavía no están activados en VotaCOAC.', 'push_disabled');
    const input = await bodyOf(request); const endpoint = clean(input.endpoint, 1000, 'la suscripción');
    await throttle(db, request, 'push-test', await sha256(endpoint), 3, 3600000);
    const sub = await db.prepare('SELECT * FROM push_subscriptions WHERE endpoint=?').bind(endpoint).first() || fail(404, 'Activa primero los avisos en este dispositivo.');
    const status = await sendPush(env, sub, { title: 'VotaCOAC', body: '¡Los avisos funcionan! Te avisaremos cuando empiece el Carnaval.', url: '/#avisos', tag: 'test' }, { ttl: 300 });
    if (status === 404 || status === 410) { await db.prepare('DELETE FROM push_subscriptions WHERE seq=?').bind(sub.seq).run(); fail(410, 'Este dispositivo ha caducado. Vuelve a activar los avisos.'); }
    if (status >= 300) fail(502, 'El servicio de avisos del navegador no ha aceptado el envío. Inténtalo más tarde.');
    return json({ ok: true });
  }
  if (path === '/api/admin/push/send' && method === 'POST') {
    const admin = await requireAdmin(request, db); const input = await bodyOf(request);
    if (!KINDS.includes(input.kind)) fail(400, 'Tipo de aviso no válido.');
    if (!pushConfigured(env)) fail(503, 'Faltan las claves VAPID del alojamiento para enviar avisos.', 'push_disabled');
    const title = clean(input.title, 80, 'el título'); const body = clean(input.body || '', 180, 'el texto', 0);
    const result = await notify(db, env, input.kind, { title, body, url: typeof input.url === 'string' ? input.url : '/' }, { dedupeKey: `manual:${crypto.randomUUID()}`, actorId: admin.id, ctx });
    await db.prepare('INSERT INTO admin_audit(id,actor_id,action,entity,before_data,after_data,reason,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(), admin.id, 'push.send', input.kind, null, JSON.stringify({ title, body }), 'Aviso enviado desde administración', Date.now()).run();
    return json(result, 201);
  }
  if (path === '/api/admin/push/pump' && method === 'POST') { await requireAdmin(request, db); return json(await pump(db, env)); }
  fail(404, 'No se ha encontrado esta operación.');
}

/**
 * Traduce los anuncios del directo (announce en server/live.mjs) a avisos push.
 * kinds: contest_start, session_start, phase_start, performance_start, voting_open, session_end.
 * Nunca lanza errores: un fallo de avisos no puede frenar el directo.
 */
export async function announceToPush(db, env, catalog, kind, payload = {}, ctx = null) {
  try {
    const session = catalog.sessions.find(s => s.id === payload.sessionId || s.performances.some(p => p.id === payload.performanceId));
    const performances = session ? [...session.performances].sort((a, b) => Date.parse(a.actTime) - Date.parse(b.actTime)) : [];
    const perf = performances.find(p => p.id === payload.performanceId); const group = catalog.groups.find(g => g.id === (payload.groupId || perf?.groupId));
    const phases = { preliminares: 'la fase preliminar', cuartos: 'los cuartos de final', semifinales: 'las semifinales', final: 'la Gran Final' };
    const send = (k, message, key, target) => notify(db, env, k, message, { dedupeKey: `${catalog.edition.id}:${key}`, target, ctx });
    if (kind === 'contest_start') return [await send('phase_start', { title: '¡Empieza el COAC 2027!', body: 'Se abre el telón del Falla. Vota cada actuación en VotaCOAC.', url: '/' }, 'contest_start')];
    if (kind === 'phase_start') return [await send('phase_start', { title: `Comienzan ${phases[payload.phase] || 'una nueva fase'}`, body: 'Consulta el calendario y prepara tus pronósticos.', url: '/' }, `phase:${payload.phase}`)];
    if (kind === 'session_start' && session) {
      const first = performances[0] && catalog.groups.find(g => g.id === performances[0].groupId);
      const out = [await send('session_start', { title: `Empieza ${session.name}`, body: `${performances.length} agrupaciones esta noche${first ? `. Abre ${first.name}` : ''}. ¡Vota en directo!`, url: '/' }, `session:${session.id}`)];
      if (first) out.push(await send('favorite_soon', { title: `${first.name} abre la sesión`, body: 'Tu favorita es la primera en salir a escena.', url: '/', tag: `fav:${performances[0].id}` }, `favorite_soon:${performances[0].id}`, { groupId: first.id }));
      return out;
    }
    if (kind === 'performance_start' && group && perf) {
      const out = [await send('performance_start', { title: `Ahora en escena: ${group.name}`, body: `${group.category}${group.locality ? ` de ${group.locality}` : ''}. ¿Apto o no apto?`, url: '/', tag: `perf:${perf.id}` }, `performance_start:${perf.id}`)];
      out.push(await send('favorite_soon', { title: `¡${group.name} ya está en escena!`, body: 'Tu favorita está actuando. Entra y vota.', url: '/', tag: `perf:${perf.id}` }, `favorite_now:${perf.id}`, { groupId: group.id }));
      const next = performances[performances.indexOf(perf) + 1]; const nextGroup = next && catalog.groups.find(g => g.id === next.groupId);
      if (nextGroup) out.push(await send('favorite_soon', { title: `${nextGroup.name} actúa a continuación`, body: 'Tu favorita sale después de la actuación actual.', url: '/', tag: `fav:${next.id}` }, `favorite_soon:${next.id}`, { groupId: nextGroup.id }));
      return out;
    }
    if (kind === 'voting_open' && group && perf) return [await send('voting_open', { title: `Votación abierta: ${group.name}`, body: 'Un toque para votar APTO o NO APTO.', url: '/', tag: `perf:${perf.id}` }, `voting_open:${perf.id}`)];
    if (kind === 'session_end' && session) return [await send('session_end', { title: `Termina ${session.name}`, body: 'Consulta cómo ha votado el público esta noche.', url: '/#rankings' }, `session_end:${session.id}`)];
    return [];
  } catch (error) { console.error('VotaCOAC announceToPush', String(error?.message || error)); return []; }
}

// Panel de seguimiento: estado del directo, participación, servicios, errores, copias e incidencias.
// Todo es de solo lectura salvo el registro de incidencias, la presencia anónima y la exportación de copia.
import { fail, json, clean, bodyOf } from './http.mjs';
import { pushConfigured, pump } from './notifications.mjs';

const MINUTE = 60000, HOUR = 3600000;
const SEVERITIES = ['info', 'warning', 'critical'];

function madridOffset(ts) {
  const v = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Madrid', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(ts).map(p => [p.type, p.value]));
  return Date.UTC(+v.year, +v.month - 1, +v.day, +v.hour, +v.minute, +v.second) - Math.floor(ts / 1000) * 1000;
}
/** Una «jornada» va de las 10:00 de un día a las 10:00 del siguiente (hora de Cádiz): una sesión que acaba de madrugada cuenta en su noche. */
export function journeyBounds(day, now = Date.now()) {
  let value = day;
  if (!value) { const local = now + madridOffset(now) - 10 * HOUR; value = new Date(local).toISOString().slice(0, 10); }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(400, 'Fecha no válida.');
  const [y, m, d] = value.split('-').map(Number); const guess = Date.UTC(y, m - 1, d, 10);
  const start = guess - madridOffset(guess); return { day: value, start, end: start + 24 * HOUR };
}

/** Guarda un error del servidor para el panel. Nunca lanza: si falla, solo queda en la consola. */
export async function logError(env, path, status, code, detail) {
  try {
    if (!env?.DB?.prepare) return;
    await env.DB.batch([
      env.DB.prepare('INSERT INTO error_log(path,code,status,detail,created_at) VALUES(?,?,?,?,?)').bind(String(path).slice(0, 120), String(code).slice(0, 60), status, detail ? String(detail).slice(0, 300) : null, Date.now()),
      env.DB.prepare('DELETE FROM error_log WHERE created_at<?').bind(Date.now() - 14 * 24 * HOUR),
    ]);
  } catch (error) { console.error('VotaCOAC error_log', String(error?.message || error)); }
}

async function safe(read, fallback = null) { try { return await read(); } catch { return fallback; } }
const count = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).first())?.n ?? 0;

async function readLive(db, editionId) {
  return safe(async () => { const row = await db.prepare('SELECT state,revision,updated_at FROM live_state WHERE edition_id=?').bind(editionId).first(); return row ? { ...JSON.parse(row.state), revision: row.revision, updatedAt: row.updated_at } : { status: 'idle' }; });
}

export async function monitorSnapshot(db, env, catalog, config, day) {
  const now = Date.now(); const { start, end, day: journey } = journeyBounds(day, now); const ed = catalog.edition.id;
  const t0 = Date.now(); const ping = await safe(() => db.prepare('SELECT 1 AS ok').run(), null); const latency = Date.now() - t0;
  const [usersTotal, usersNew, sessionsActive, online, votesTotal, votesDay, votesHour, participantsDay, errorsHour, pushSubs, pushQueued] = await Promise.all([
    count(db, 'SELECT COUNT(*) AS n FROM users'),
    count(db, 'SELECT COUNT(*) AS n FROM users WHERE created_at>=? AND created_at<?', start, end),
    count(db, 'SELECT COUNT(DISTINCT user_id) AS n FROM auth_sessions WHERE expires_at>?', now),
    count(db, 'SELECT COUNT(*) AS n FROM presence WHERE seen_at>?', now - 5 * MINUTE),
    count(db, 'SELECT COUNT(*) AS n FROM votes WHERE edition_id=?', ed),
    count(db, 'SELECT COUNT(*) AS n FROM votes WHERE edition_id=? AND created_at>=? AND created_at<?', ed, start, end),
    count(db, 'SELECT COUNT(*) AS n FROM votes WHERE edition_id=? AND created_at>?', ed, now - HOUR),
    count(db, 'SELECT COUNT(DISTINCT user_id) AS n FROM votes WHERE edition_id=? AND created_at>=? AND created_at<?', ed, start, end),
    count(db, 'SELECT COUNT(*) AS n FROM error_log WHERE created_at>?', now - HOUR),
    count(db, 'SELECT COUNT(*) AS n FROM push_subscriptions'),
    count(db, "SELECT COUNT(*) AS n FROM notification_log WHERE status IN ('queued','sending')"),
  ]);
  const byGroup = (await db.prepare('SELECT group_id,voting_type,COUNT(*) AS n FROM votes WHERE edition_id=? AND created_at>=? AND created_at<? GROUP BY group_id,voting_type').bind(ed, start, end).all()).results;
  const groups = new Map();
  for (const row of byGroup) { const g = catalog.groups.find(x => x.id === row.group_id); const entry = groups.get(row.group_id) || { groupId: row.group_id, name: g?.name || row.group_id, category: g?.category || '', votes: 0, apto: 0, advanced: 0, aguja: 0 }; entry.votes += row.n; entry[row.voting_type === 'Avanzado' ? 'advanced' : row.voting_type === 'Apto/No Apto' ? 'apto' : 'aguja'] += row.n; groups.set(row.group_id, entry); }
  const participation = [...groups.values()].sort((a, b) => b.votes - a.votes);
  const buckets = (await db.prepare('SELECT CAST((created_at-?)/900000 AS INTEGER) AS b,COUNT(*) AS n FROM votes WHERE edition_id=? AND created_at>=? AND created_at<? GROUP BY b ORDER BY b').bind(start, ed, start, end).all()).results;
  const timeline = buckets.map(b => ({ at: start + b.b * 15 * MINUTE, votes: b.n }));
  const errors = (await db.prepare('SELECT path,code,status,detail,created_at FROM error_log ORDER BY created_at DESC LIMIT 20').all()).results;
  const backup = await safe(async () => JSON.parse((await db.prepare("SELECT value FROM settings WHERE key='backup:last'").first())?.value || 'null'));
  const live = await readLive(db, ed);
  const sizeBytes = ping?.meta?.size_after ?? null;
  const tables = Object.fromEntries(await Promise.all(['users', 'votes', 'auth_sessions', 'push_subscriptions', 'presence', 'error_log', 'admin_audit', 'integration_events'].map(async t => [t, await count(db, `SELECT COUNT(*) AS n FROM ${t}`)])));

  // Alertas que requieren intervención.
  const alerts = [];
  if (!ping) alerts.push({ level: 'critical', title: 'La base de datos no responde', detail: 'Las votaciones y el acceso pueden fallar. Revisa el estado del alojamiento.' });
  else if (latency > 800) alerts.push({ level: 'warning', title: 'La base de datos va lenta', detail: `Ha tardado ${latency} ms en responder.` });
  if (errorsHour >= 20) alerts.push({ level: 'critical', title: `${errorsHour} errores del servidor en la última hora`, detail: 'Consulta «Errores recientes» para ver qué operación falla.' });
  else if (errorsHour >= 3) alerts.push({ level: 'warning', title: `${errorsHour} errores del servidor en la última hora`, detail: 'Puede ser algo puntual. Vigílalo.' });
  if (!pushConfigured(env)) alerts.push({ level: 'warning', title: 'Avisos push desactivados', detail: 'Faltan las claves VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY en el alojamiento.' });
  if (pushQueued > 0) alerts.push({ level: 'info', title: `${pushQueued} aviso(s) enviándose`, detail: 'Se completan solos mientras haya visitas o mientras este panel esté abierto.' });
  if (!backup || now - backup.at > 24 * HOUR) alerts.push({ level: 'warning', title: 'No hay copia descargada en las últimas 24 horas', detail: 'Descarga una copia antes de cada sesión desde este panel.' });
  const review = catalog.groups.filter(g => g.needsReview).length;
  if (review) alerts.push({ level: 'info', title: `${review} agrupación(es) con el nombre pendiente de revisar`, detail: 'Revísalas en «Agrupaciones».' });
  if (catalog.edition.votingOpen !== false && config?.stage === 'antes') alerts.push({ level: 'info', title: 'Votaciones permitidas en la previa', detail: 'Cada actuación sigue respetando su fecha de apertura.' });
  const openIncidents = await count(db, "SELECT COUNT(*) AS n FROM incidents WHERE status='open' AND severity='critical'");
  if (openIncidents) alerts.push({ level: 'critical', title: `${openIncidents} incidencia(s) crítica(s) abierta(s)`, detail: 'Revisa el registro de incidencias.' });

  // Las alertas críticas quedan también en el registro de incidencias (una por hora y tipo).
  for (const alert of alerts.filter(a => a.level === 'critical' && !a.title.includes('incidencia'))) {
    const key = alert.title.replace(/\d+/g, 'n').replace(/[^a-z]/gi, '').slice(0, 30);
    await safe(() => db.prepare('INSERT OR IGNORE INTO incidents(id,edition_id,session_id,severity,source,title,detail,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(`auto-${Math.floor(now / HOUR)}-${key}`, ed, live?.sessionId || null, 'critical', 'sistema', alert.title, alert.detail, 'open', null, now).run());
  }

  return {
    generatedAt: now, journey: { day: journey, start, end }, live,
    counts: { usersTotal, usersNew, sessionsActive, online, votesTotal, votesDay, votesHour, participantsDay },
    participation, timeline, errors, alerts,
    services: { database: { ok: !!ping, latencyMs: latency, sizeBytes }, push: { configured: pushConfigured(env), subscriptions: pushSubs, queued: pushQueued }, errorsLastHour: errorsHour, votingOpen: catalog.edition.votingOpen !== false, stage: config?.stage || 'antes' },
    backup, usage: { tables, sizeBytes },
    log: await journeyLog(db, ed, start, end),
  };
}

/** Registro de la jornada: incidencias, acciones de administración, directo y avisos, en orden cronológico. */
async function journeyLog(db, editionId, start, end) {
  const [incidents, audit, live, pushes] = await Promise.all([
    safe(async () => (await db.prepare('SELECT id,session_id,severity,source,title,detail,status,created_at,resolved_at FROM incidents WHERE created_at>=? AND created_at<? ORDER BY created_at DESC LIMIT 200').bind(start, end).all()).results, []),
    safe(async () => (await db.prepare('SELECT a.action,a.entity,a.reason,a.created_at,u.name AS actor FROM admin_audit a LEFT JOIN users u ON u.id=a.actor_id WHERE a.created_at>=? AND a.created_at<? ORDER BY a.created_at DESC LIMIT 200').bind(start, end).all()).results, []),
    safe(async () => (await db.prepare('SELECT action,automatic,detail,created_at FROM live_log WHERE edition_id=? AND created_at>=? AND created_at<? ORDER BY created_at DESC LIMIT 300').bind(editionId, start, end).all()).results, []),
    safe(async () => (await db.prepare('SELECT kind,payload,status,sent,failed,created_at FROM notification_log WHERE created_at>=? AND created_at<? ORDER BY created_at DESC LIMIT 100').bind(start, end).all()).results, []),
  ]);
  const entries = [
    ...incidents.map(i => ({ type: 'incident', at: i.created_at, id: i.id, severity: i.severity, status: i.status, title: i.title, detail: i.detail || '', source: i.source, sessionId: i.session_id, resolvedAt: i.resolved_at })),
    ...audit.map(a => ({ type: 'admin', at: a.created_at, title: a.action, detail: [a.entity, a.reason].filter(Boolean).join(' · '), actor: a.actor || '' })),
    ...live.map(l => ({ type: 'live', at: l.created_at, title: l.action, detail: summarize(l.detail), automatic: !!l.automatic })),
    ...pushes.map(p => ({ type: 'push', at: p.created_at, title: safeTitle(p.payload), detail: `${p.kind} · ${p.status} · ${p.sent} enviados${p.failed ? `, ${p.failed} fallidos` : ''}` })),
  ];
  return entries.sort((a, b) => b.at - a.at).slice(0, 400);
}
const summarize = detail => { try { const d = JSON.parse(detail || '{}'); return Object.entries(d).filter(([, v]) => v != null && typeof v !== 'object').map(([k, v]) => `${k}: ${v}`).join(' · ').slice(0, 200); } catch { return ''; } };
const safeTitle = payload => { try { return JSON.parse(payload).title; } catch { return 'Aviso'; } };

export async function handleMonitoring(request, env, { db, requireAdmin, loadCatalog, getConfig, ctx }) {
  const url = new URL(request.url); const path = url.pathname; const method = request.method;
  if (path === '/api/presence' && method === 'POST') {
    const input = await bodyOf(request); const visitor = typeof input.visitor === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(input.visitor) ? input.visitor : fail(400, 'Identificador no válido.'); const now = Date.now();
    // Solo se escribe si la última señal tiene más de 90 segundos: muchas pestañas no multiplican las escrituras.
    await db.prepare('INSERT INTO presence(visitor,seen_at) VALUES(?,?) ON CONFLICT(visitor) DO UPDATE SET seen_at=excluded.seen_at WHERE presence.seen_at<?').bind(visitor, now, now - 90000).run();
    if (Math.random() < 0.01) await db.prepare('DELETE FROM presence WHERE seen_at<?').bind(now - 24 * HOUR).run();
    if (ctx?.waitUntil && Math.random() < 0.2) ctx.waitUntil(pump(db, env).catch(() => undefined)); // las visitas ayudan a terminar los avisos pendientes
    return json({ ok: true, next: 120 });
  }
  const admin = await requireAdmin(request, db); const catalog = await loadCatalog(db);
  if (path === '/api/admin/monitor' && method === 'GET') {
    const { config } = await getConfig(db, catalog.edition.id);
    return json(await monitorSnapshot(db, env, catalog, config, url.searchParams.get('day') || ''));
  }
  if (path === '/api/admin/incidents' && method === 'POST') {
    const input = await bodyOf(request); if (!SEVERITIES.includes(input.severity)) fail(400, 'Gravedad no válida.');
    const id = crypto.randomUUID(); const title = clean(input.title, 140, 'el título'); const detail = clean(input.detail || '', 1000, 'el detalle', 0);
    const sessionId = typeof input.sessionId === 'string' && catalog.sessions.some(s => s.id === input.sessionId) ? input.sessionId : null;
    await db.prepare('INSERT INTO incidents(id,edition_id,session_id,severity,source,title,detail,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id, catalog.edition.id, sessionId, input.severity, 'admin', title, detail, 'open', admin.id, Date.now()).run();
    return json({ ok: true, id }, 201);
  }
  if (path === '/api/admin/incidents' && method === 'PATCH') {
    const input = await bodyOf(request); const id = clean(input.id, 64, 'la incidencia'); const status = input.status === 'resolved' ? 'resolved' : input.status === 'open' ? 'open' : fail(400, 'Estado no válido.');
    const result = await db.prepare('UPDATE incidents SET status=?,resolved_at=? WHERE id=?').bind(status, status === 'resolved' ? Date.now() : null, id).run();
    if (!result.meta?.changes) fail(404, 'No se ha encontrado la incidencia.');
    return json({ ok: true });
  }
  if (path === '/api/admin/backup' && method === 'GET') {
    // Copia de los datos de la competición. No incluye emails, contraseñas ni sesiones: los votos van ligados a un identificador interno.
    const all = async sql => (await db.prepare(sql).all()).results;
    const data = {
      format: 'votacoac-backup-1', createdAt: new Date().toISOString(), edition: catalog.edition,
      settings: await all("SELECT key,value,updated_at FROM settings WHERE key NOT LIKE 'backup:%'"),
      editionCatalogs: await all('SELECT * FROM edition_catalogs'), moduleSettings: await all('SELECT * FROM module_settings'),
      officialResults: await all('SELECT * FROM official_results'), resultPublications: await all('SELECT * FROM result_publications'),
      votes: await all('SELECT id,user_id,edition_id,performance_id,group_id,group_name,category,voting_type,score,apto,details,created_at FROM votes'),
      phaseForecasts: await all('SELECT * FROM phase_forecasts'), predictions: await all('SELECT * FROM predictions'), favorites: await all('SELECT * FROM favorites'),
      liveState: await safe(() => all('SELECT * FROM live_state'), []), voteWindows: await safe(() => all('SELECT * FROM vote_windows'), []),
    };
    const at = Date.now(); const summary = { at, votes: data.votes.length, by: admin.name };
    await db.batch([
      db.prepare("INSERT INTO settings(key,value,updated_at) VALUES('backup:last',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(JSON.stringify(summary), at),
      db.prepare('INSERT INTO admin_audit(id,actor_id,action,entity,before_data,after_data,reason,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(), admin.id, 'backup.export', catalog.edition.id, null, JSON.stringify(summary), 'Copia descargada desde el panel de seguimiento', at),
    ]);
    const name = `votacoac-copia-${new Date(at).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
    return json(data, 200, { 'Content-Disposition': `attachment; filename="${name}"` });
  }
  if (path === '/api/admin/social/data' && method === 'GET') {
    // Medias por apartado del modo jurado. Lee los apartados numéricos que existan, aunque el formulario cambie.
    const sections = (await db.prepare("SELECT v.group_id AS groupId,j.key AS section,AVG(j.value) AS average,COUNT(*) AS count FROM votes v JOIN json_each(v.details) j LEFT JOIN account_moderation m ON m.user_id=v.user_id WHERE v.edition_id=? AND v.voting_type='Avanzado' AND v.details IS NOT NULL AND j.type IN ('integer','real') AND COALESCE(m.status,'active')<>'suspended' GROUP BY v.group_id,j.key").bind(catalog.edition.id).all()).results;
    const officialResults = (await db.prepare('SELECT phase,category,group_id AS groupId,position,source,updated_at AS updatedAt FROM official_results WHERE edition_id=? ORDER BY phase,category,position,group_id').bind(catalog.edition.id).all()).results;
    return json({ sections, officialResults });
  }
  fail(404, 'No se ha encontrado esta operación.');
}

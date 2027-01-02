// Directo de VotaCOAC: qué se ve en la web pública, ventanas de votación por actuación y mando del administrador.
// Reglas:
// - Ninguna acción irreversible ocurre por horario. El horario solo genera sugerencias que el administrador confirma.
// - Lo automático se limita a acciones reversibles: abrir la votación de la agrupación que el administrador pone en escena
//   y cerrarla unos minutos después de que termine (closes_at), además de derivar la sesión del día y las cuentas atrás.
// - Votación diaria (dailyVoting): cada día de sesión las agrupaciones de esa sesión se pueden votar desde las 20:00
//   (hora de Madrid) hasta las 12:00 del día siguiente, sin que nadie tenga que pulsar nada. Se desactiva desde el panel.
// - Cada orden lleva la revisión que vio el móvil: si dos dispositivos pulsan a la vez, solo vale la primera.
import { fail, json, bodyOf, idOf, clean } from './http.mjs';
import { announceToPush } from './notifications.mjs';
import { publicCached, invalidatePublic } from './public-cache.mjs';
import { audit, event, getConfig, PHASES, recordMetrics } from './competition-core.mjs';

export const LIVE_STATUSES = ['idle', 'live', 'break', 'paused', 'finished'];
const DEFAULTS = Object.freeze({
  contestStartedAt: null, announcedStartAt: null, status: 'idle', pausedFrom: null,
  sessionId: null, sessionStartedAt: null, currentPerformanceId: null, performanceStartedAt: null,
  order: {}, withdrawn: [], finishedSessions: [],
  automation: true, autoCloseMinutes: 10, slotMinutes: 30, breakUntil: null, notice: '', delayMinutes: 0,
  dailyVoting: true, dailyOpenTime: '20:00', dailyCloseTime: '12:00',
});
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const SUGGEST_EARLY = 15 * 60000; // una sesión se sugiere iniciar 15 minutos antes de su primera actuación
const SUGGEST_LATE = 5 * 60000;   // la siguiente agrupación se sugiere cuando lleva 5 minutos de retraso estimado

export function normalizeLive(raw) {
  const s = { ...structuredClone(DEFAULTS), ...(raw && typeof raw === 'object' ? raw : {}) };
  if (!LIVE_STATUSES.includes(s.status)) s.status = 'idle';
  if (!Array.isArray(s.withdrawn)) s.withdrawn = [];
  if (!Array.isArray(s.finishedSessions)) s.finishedSessions = [];
  if (!s.order || typeof s.order !== 'object' || Array.isArray(s.order)) s.order = {};
  s.autoCloseMinutes = Number.isFinite(s.autoCloseMinutes) ? Math.min(Math.max(Math.round(s.autoCloseMinutes), 0), 120) : 10;
  s.delayMinutes = Number.isFinite(s.delayMinutes) ? Math.min(Math.max(Math.round(s.delayMinutes), -120), 240) : 0;
  s.slotMinutes = Number.isFinite(s.slotMinutes) ? Math.min(Math.max(Math.round(s.slotMinutes), 10), 90) : 30;
  s.automation = s.automation !== false;
  s.dailyVoting = s.dailyVoting !== false;
  if (!TIME.test(s.dailyOpenTime)) s.dailyOpenTime = DEFAULTS.dailyOpenTime;
  if (!TIME.test(s.dailyCloseTime)) s.dailyCloseTime = DEFAULTS.dailyCloseTime;
  return s;
}
export async function readLive(db, editionId) {
  const row = await db.prepare('SELECT state,revision,updated_at FROM live_state WHERE edition_id=?').bind(editionId).first();
  return { state: normalizeLive(row ? JSON.parse(row.state) : null), revision: row?.revision || 0, updatedAt: row?.updated_at || null };
}
export async function readWindows(db, editionId) {
  return (await db.prepare('SELECT performance_id,opened_at,closes_at,closed_at FROM vote_windows WHERE edition_id=?').bind(editionId).all()).results;
}
export const windowOpen = (w, now = Date.now()) => !!w && w.closed_at == null && (w.closes_at == null || w.closes_at > now);

// Horas de Madrid sin dependencias: se calcula el desfase de la zona para cada instante.
const madridFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function madridParts(ms) { const p = Object.fromEntries(madridFormat.formatToParts(new Date(ms)).map(x => [x.type, x.value])); return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute }; }
const offsetAt = ms => { const p = madridParts(ms); return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - Math.floor(ms / 60000) * 60000; };
/** Instante UTC de una hora de Madrid («HH:MM») el día de `dayMs` más `plusDays`. */
export function madridAt(dayMs, time, plusDays = 0) {
  const p = madridParts(dayMs); const [h, mi] = time.split(':').map(Number); const guess = Date.UTC(p.y, p.m - 1, p.d + plusDays, h, mi);
  const first = guess - offsetAt(guess); return guess - offsetAt(first);
}
/** Ventana diaria de una sesión: desde la hora de apertura del día de la sesión hasta la de cierre (al día siguiente si es anterior). */
export function dailyWindow(session, live) {
  const start = startsAt(session); if (!Number.isFinite(start)) return null;
  const opensAt = madridAt(start, live.dailyOpenTime); const closesAt = madridAt(start, live.dailyCloseTime, live.dailyCloseTime <= live.dailyOpenTime ? 1 : 0);
  return { opensAt, closesAt };
}
const dailyOpened = (catalog, live, performanceId, now) => { if (!live.dailyVoting || live.withdrawn.includes(performanceId)) return false; const session = catalog.sessions.find(s => s.performances.some(p => p.id === performanceId)); const w = session && dailyWindow(session, live); return !!w && w.opensAt <= now; };
export function dailyOpen(catalog, live, performanceId, now = Date.now()) {
  if (!live.dailyVoting || live.withdrawn.includes(performanceId)) return false;
  const session = catalog.sessions.find(s => s.performances.some(p => p.id === performanceId)); const w = session && dailyWindow(session, live);
  return !!w && w.opensAt <= now && now < w.closesAt;
}
/** Sesión que protagoniza la portada: la que tiene la votación abierta o, si no, la próxima en abrirse. */
export function dailySession(catalog, live, now = Date.now()) {
  const list = catalog.sessions.filter(s => s.performances.length).map(s => ({ s, w: dailyWindow(s, live) })).filter(x => x.w && now < x.w.closesAt).sort((a, b) => a.w.opensAt - b.w.opensAt);
  return list.find(x => x.w.opensAt <= now) || list[0] || null;
}
const startsAt = session => Math.min(...session.performances.map(p => Date.parse(p.actTime)).filter(Number.isFinite));
export function sessionOrder(catalog, live, sessionId) {
  const session = catalog.sessions.find(s => s.id === sessionId); if (!session) return [];
  const ids = [...session.performances].sort((a, b) => Date.parse(a.actTime) - Date.parse(b.actTime) || 0).map(p => p.id);
  const saved = Array.isArray(live.order[sessionId]) ? live.order[sessionId].filter(id => ids.includes(id)) : [];
  return [...new Set([...saved, ...ids])];
}
const activeOrder = (catalog, live, sessionId) => sessionOrder(catalog, live, sessionId).filter(id => !live.withdrawn.includes(id));
function neighbours(catalog, live) {
  const order = live.sessionId ? activeOrder(catalog, live, live.sessionId) : [];
  const index = live.currentPerformanceId ? order.indexOf(live.currentPerformanceId) : -1;
  return { order, previous: index > 0 ? order[index - 1] : null, next: index >= 0 ? order[index + 1] ?? null : (live.status === 'live' || live.status === 'break') && live.sessionId ? order[0] ?? null : null };
}
/**
 * Hora estimada de una actuación. Si el calendario solo publica la hora de inicio de la sesión (todas las actuaciones
 * con la misma hora), se reparte por turnos de `slotMinutes`; con la sesión en marcha, se cuenta desde quien está en escena.
 */
export function estimateAt(catalog, live, performanceId) {
  const session = catalog.sessions.find(s => s.performances.some(p => p.id === performanceId)); if (!session) return NaN;
  const perf = session.performances.find(p => p.id === performanceId); const delay = live.delayMinutes * 60000; const slot = live.slotMinutes * 60000;
  const order = activeOrder(catalog, live, session.id); const index = Math.max(0, order.indexOf(performanceId));
  const times = new Set(session.performances.map(p => p.actTime)); const scheduled = Date.parse(perf.actTime);
  const planned = times.size > 1 ? scheduled + delay : startsAt(session) + delay + index * slot;
  if (session.id === live.sessionId && live.currentPerformanceId && live.performanceStartedAt) {
    const current = order.indexOf(live.currentPerformanceId);
    if (current >= 0 && index > current) return Math.max(planned, live.performanceStartedAt + (index - current) * slot);
  }
  return planned;
}
function performanceInfo(catalog, live, windows, performanceId, now, extra = {}) {
  if (!performanceId) return null;
  const session = catalog.sessions.find(s => s.performances.some(p => p.id === performanceId)); const perf = session?.performances.find(p => p.id === performanceId);
  const group = perf && catalog.groups.find(g => g.id === perf.groupId); if (!group) return null;
  const order = activeOrder(catalog, live, session.id); const w = windows.find(x => x.performance_id === performanceId);
  return { performanceId, sessionId: session.id, number: order.indexOf(performanceId) + 1 || null, groupId: group.id, name: group.name, category: group.category, locality: group.locality || '', author: group.author || '', director: group.director || '', imageUrl: group.imageUrl || '', estimatedAt: new Date(estimateAt(catalog, live, performanceId)).toISOString(), withdrawn: live.withdrawn.includes(performanceId), vote: { open: windowOpen(w, now) || dailyOpen(catalog, live, performanceId, now), opened: !!w || dailyOpened(catalog, live, performanceId, now), closesAt: w && w.closed_at == null && w.closes_at ? new Date(w.closes_at).toISOString() : null }, ...extra };
}
const sessionInfo = (session, live) => session && { id: session.id, name: session.name, phase: PHASES.includes(session.phase) ? session.phase : 'preliminares', date: session.date, time: session.time, location: session.location, startsAt: Number.isFinite(startsAt(session)) ? new Date(startsAt(session) + live.delayMinutes * 60000).toISOString() : null, finished: live.finishedSessions.includes(session.id), performances: session.performances.length };
function upcomingSession(catalog, live, now) {
  return [...catalog.sessions].filter(s => s.performances.length && !live.finishedSessions.includes(s.id) && s.id !== live.sessionId && startsAt(s) + 6 * 3600000 > now).sort((a, b) => startsAt(a) - startsAt(b))[0] || null;
}

function dailyInfo(catalog, live, now) {
  const base = { enabled: live.dailyVoting, openTime: live.dailyOpenTime, closeTime: live.dailyCloseTime };
  const found = live.dailyVoting ? dailySession(catalog, live, now) : null; if (!found) return { ...base, session: null, opensAt: null, closesAt: null, open: false, performances: [] };
  return { ...base, session: sessionInfo(found.s, live), opensAt: new Date(found.w.opensAt).toISOString(), closesAt: new Date(found.w.closesAt).toISOString(), open: found.w.opensAt <= now, performances: sessionOrder(catalog, live, found.s.id).filter(id => !live.withdrawn.includes(id)) };
}
/** Vista pública del directo. Es la misma que ve el administrador en su previsualización. */
export function publicLive(catalog, live, windows, revision, now = Date.now()) {
  const session = catalog.sessions.find(s => s.id === live.sessionId) || null; const { order, previous, next } = neighbours(catalog, live);
  const first = [...catalog.sessions].filter(s => s.performances.length).sort((a, b) => startsAt(a) - startsAt(b))[0] || null;
  const nextSession = upcomingSession(catalog, live, now);
  const lineup = session ? sessionOrder(catalog, live, session.id).map(id => { const info = performanceInfo(catalog, live, windows, id, now); const position = order.indexOf(id); const current = order.indexOf(live.currentPerformanceId); return info && { performanceId: id, groupId: info.groupId, name: info.name, category: info.category, number: info.number, estimatedAt: info.estimatedAt, state: info.withdrawn ? 'withdrawn' : id === live.currentPerformanceId ? 'current' : current >= 0 && position < current ? 'done' : 'upcoming', voteOpen: info.vote.open }; }).filter(Boolean) : [];
  const contestStart = first && Number.isFinite(startsAt(first)) ? new Date(startsAt(first)).toISOString() : live.announcedStartAt;
  return {
    revision, serverTime: now, status: live.status, notice: live.notice, delayMinutes: live.delayMinutes, breakUntil: live.breakUntil ? new Date(live.breakUntil).toISOString() : null,
    contest: { started: !!live.contestStartedAt, startedAt: live.contestStartedAt ? new Date(live.contestStartedAt).toISOString() : null, startsAt: contestStart || null, firstSession: sessionInfo(first, live), scheduleKnown: !!first },
    session: sessionInfo(session, live), nextSession: sessionInfo(nextSession, live),
    previous: performanceInfo(catalog, live, windows, previous, now), current: performanceInfo(catalog, live, windows, live.currentPerformanceId, now, { startedAt: live.performanceStartedAt ? new Date(live.performanceStartedAt).toISOString() : null }), next: performanceInfo(catalog, live, windows, next, now),
    lineup, openPerformances: [...new Set([...windows.filter(w => windowOpen(w, now)).map(w => w.performance_id), ...catalog.sessions.flatMap(x => x.performances).filter(p => dailyOpen(catalog, live, p.id, now)).map(p => p.id)])],
    daily: dailyInfo(catalog, live, now),
  };
}
export async function getLiveState(db, catalog) {
  return publicCached(db, 'live:' + catalog.edition.id, async () => {
    const [{ state, revision }, windows] = await Promise.all([readLive(db, catalog.edition.id), readWindows(db, catalog.edition.id)]);
    return publicLive(catalog, state, windows, revision);
  }, 2000);
}

/** Sugerencias del automatismo. Nunca se aplican solas: el administrador las confirma desde el móvil. */
export function suggestions(catalog, live, windows, now = Date.now()) {
  if (!live.automation || !live.contestStartedAt || live.status === 'paused') return [];
  const list = []; const { next } = neighbours(catalog, live); const est = id => estimateAt(catalog, live, id);
  const name = id => { const p = catalog.sessions.flatMap(s => s.performances).find(x => x.id === id); return catalog.groups.find(g => g.id === p?.groupId)?.name || id; };
  if (live.status === 'idle' || live.status === 'finished') {
    const upcoming = upcomingSession(catalog, live, now);
    if (upcoming && startsAt(upcoming) + live.delayMinutes * 60000 - SUGGEST_EARLY <= now) list.push({ id: 'start_session:' + upcoming.id, action: 'start_session', params: { sessionId: upcoming.id }, title: `Iniciar «${upcoming.name}»`, reason: 'Según el horario publicado, la sesión empieza en breve o ya debería haber empezado.' });
  }
  if (live.status === 'live' && next && est(next) + SUGGEST_LATE <= now && (!live.currentPerformanceId || (live.performanceStartedAt || 0) + 15 * 60000 <= now)) list.push({ id: 'next:' + next, action: 'next', params: {}, title: `Poner en escena a «${name(next)}»`, reason: 'Según el horario estimado ya debería estar actuando. Confírmalo solo si ya ha salido al escenario.' });
  if (live.status === 'live' && live.currentPerformanceId && !next && (live.performanceStartedAt || 0) + 45 * 60000 <= now) list.push({ id: 'finish_session:' + live.sessionId, action: 'finish_session', params: {}, title: 'Finalizar la sesión', reason: 'La última agrupación lleva más de 45 minutos en escena.' });
  if (live.status === 'break' && live.breakUntil && live.breakUntil <= now) list.push({ id: 'resume', action: 'resume', params: {}, title: 'Terminar el descanso', reason: 'El tiempo de descanso previsto ha terminado.' });
  if (live.currentPerformanceId && live.status === 'live' && !windowOpen(windows.find(w => w.performance_id === live.currentPerformanceId), now) && !windows.some(w => w.performance_id === live.currentPerformanceId)) list.push({ id: 'open_vote:' + live.currentPerformanceId, action: 'open_vote', params: {}, title: `Abrir la votación de «${name(live.currentPerformanceId)}»`, reason: 'La agrupación está en escena y su votación aún no se ha abierto.' });
  return list;
}

/** Comprobación previa al botón INICIAR COAC 2027. `blocking` impide iniciar. */
export async function preflight(db, catalog, live) {
  const checks = []; const add = (id, ok, label, detail, blocking = true) => checks.push({ id, ok: !!ok, label, detail, blocking });
  let database = false; try { await db.prepare('SELECT 1 AS ok FROM live_state LIMIT 1').first(); await db.prepare('SELECT 1 AS ok FROM vote_windows LIMIT 1').first(); database = true; } catch { database = false; }
  add('database', database, 'Base de datos y tablas del directo', database ? 'Responde correctamente.' : 'No responde o faltan migraciones (0004_live_control).');
  add('voting', catalog.edition.votingOpen !== false, 'Interruptor general de votaciones', catalog.edition.votingOpen !== false ? 'Activado en la edición.' : 'Está desactivado en Administración › Edición.');
  add('demo', !catalog.edition.demo, 'Edición real', catalog.edition.demo ? 'La edición activa está marcada como demostración.' : `${catalog.edition.name}.`);
  const sessions = catalog.sessions.filter(s => s.performances.length);
  add('sessions', sessions.length > 0, 'Calendario con actuaciones', sessions.length ? `${sessions.length} sesiones con orden de actuación.` : 'Todavía no hay sesiones con orden de actuación.');
  const known = new Set(catalog.groups.map(g => g.id)); const broken = catalog.sessions.flatMap(s => s.performances).filter(p => !known.has(p.groupId));
  add('groups', !broken.length, 'Actuaciones enlazadas a agrupaciones', broken.length ? `${broken.length} actuaciones apuntan a agrupaciones inexistentes.` : 'Todas las actuaciones tienen su agrupación.');
  const review = catalog.groups.filter(g => g.needsReview).length;
  add('review', !review, 'Nombres revisados', review ? `${review} agrupaciones siguen marcadas «por revisar».` : 'Sin nombres pendientes.', false);
  const stale = (await db.prepare('SELECT COUNT(*) AS n FROM vote_windows WHERE edition_id=? AND closed_at IS NULL AND (closes_at IS NULL OR closes_at>?)').bind(catalog.edition.id, Date.now()).first())?.n || 0;
  add('windows', !stale || live.contestStartedAt, 'Sin votaciones abiertas de ensayos', stale && !live.contestStartedAt ? `${stale} votaciones abiertas antes del inicio. Se cerrarán al iniciar.` : 'Correcto.', false);
  return { ready: checks.every(c => c.ok || !c.blocking), checks };
}

const openWindow = (db, editionId, id, now) => db.prepare('INSERT INTO vote_windows(edition_id,performance_id,opened_at,closes_at,closed_at,updated_at) VALUES(?,?,?,NULL,NULL,?) ON CONFLICT(edition_id,performance_id) DO UPDATE SET closes_at=NULL,closed_at=NULL,updated_at=excluded.updated_at').bind(editionId, id, now, now);
const closeWindowAt = (db, editionId, id, at, now) => db.prepare('UPDATE vote_windows SET closes_at=CASE WHEN closes_at IS NOT NULL AND closes_at<? THEN closes_at ELSE ? END,updated_at=? WHERE edition_id=? AND performance_id=? AND closed_at IS NULL').bind(at, at, now, editionId, id);
const closeWindowNow = (db, editionId, id, now) => db.prepare('UPDATE vote_windows SET closed_at=CASE WHEN closes_at IS NOT NULL AND closes_at<? THEN closes_at ELSE ? END,closes_at=NULL,updated_at=? WHERE edition_id=? AND performance_id=? AND closed_at IS NULL').bind(now, now, now, editionId, id);
const closeAllNow = (db, editionId, now) => db.prepare('UPDATE vote_windows SET closed_at=CASE WHEN closes_at IS NOT NULL AND closes_at<? THEN closes_at ELSE ? END,closes_at=NULL,updated_at=? WHERE edition_id=? AND closed_at IS NULL').bind(now, now, now, editionId);

/** Único punto en el que el directo emite eventos. El módulo de avisos puede conectarse aquí. */
export async function announce(db, env, catalog, kind, payload, executionCtx = null) {
  try { await event(db, catalog.edition.id, 'live.' + kind, payload.performanceId || payload.sessionId || catalog.edition.id, payload).run(); }
  catch (error) { console.error('VotaCOAC live announce failed', kind, String(error?.message || error).slice(0, 120)); }
  // Avisos push: nunca lanza errores y cada aviso se envía una sola vez (deduplicado por sesión y actuación).
  await announceToPush(db, env, catalog, kind, payload, executionCtx);
}

/** Aplica una orden del panel. Devuelve el nuevo estado y las sentencias extra que la acompañan. */
export function applyAction(catalog, live, windows, input, now = Date.now()) {
  const s = normalizeLive(structuredClone(live)); const editionId = catalog.edition.id; const ops = []; const notices = [];
  const allPerformances = catalog.sessions.flatMap(x => x.performances);
  const perfOf = id => { const p = allPerformances.find(x => x.id === id); if (!p) fail(404, 'No se ha encontrado esa actuación.'); return p; };
  const isOpen = id => windowOpen(windows.find(w => w.performance_id === id), now);
  const graceClose = id => { if (id && isOpen(id)) ops.push(['close_at', id, now + s.autoCloseMinutes * 60000]); };
  const requireContest = () => { if (!s.contestStartedAt) fail(409, 'Primero pulsa INICIAR COAC 2027.', 'contest_not_started'); };
  const requireSession = () => { if (!s.sessionId || !['live', 'break', 'paused'].includes(s.status)) fail(409, 'No hay ninguna sesión en marcha.', 'no_session'); };
  const putOnStage = id => {
    if (s.withdrawn.includes(id)) fail(409, 'Esa agrupación está marcada como baja.');
    if (id !== s.currentPerformanceId) graceClose(s.currentPerformanceId);
    s.currentPerformanceId = id; s.performanceStartedAt = now; s.status = 'live'; s.breakUntil = null; s.pausedFrom = null;
    if (s.automation) ops.push(['open', id]);
    notices.push(['performance_start', { sessionId: s.sessionId, performanceId: id, groupId: perfOf(id).groupId }]);
    if (s.automation) notices.push(['voting_open', { sessionId: s.sessionId, performanceId: id, groupId: perfOf(id).groupId }]);
  };
  const action = input.action;
  switch (action) {
    case 'start_contest': {
      if (s.contestStartedAt) fail(409, 'El COAC 2027 ya está iniciado.');
      s.contestStartedAt = now; ops.push(['close_all']); notices.push(['contest_start', {}]); break;
    }
    case 'stop_contest': {
      if (!s.contestStartedAt) fail(409, 'El concurso no está iniciado.');
      Object.assign(s, { contestStartedAt: null, status: 'idle', sessionId: null, currentPerformanceId: null, performanceStartedAt: null, sessionStartedAt: null, breakUntil: null, pausedFrom: null }); ops.push(['close_all']); break;
    }
    case 'schedule': {
      const value = input.announcedStartAt; if (value != null && value !== '' && !Number.isFinite(Date.parse(value))) fail(400, 'Fecha no válida.');
      s.announcedStartAt = value ? new Date(value).toISOString() : null; break;
    }
    case 'start_session': {
      requireContest(); const id = idOf(input.sessionId); const session = catalog.sessions.find(x => x.id === id); if (!session) fail(404, 'No se ha encontrado esa sesión.');
      if (!session.performances.length) fail(409, 'Esa sesión no tiene orden de actuación.');
      graceClose(s.currentPerformanceId);
      const phaseChanged = s.sessionId && catalog.sessions.find(x => x.id === s.sessionId)?.phase !== session.phase;
      Object.assign(s, { sessionId: id, sessionStartedAt: now, status: 'live', currentPerformanceId: null, performanceStartedAt: null, breakUntil: null, pausedFrom: null });
      s.finishedSessions = s.finishedSessions.filter(x => x !== id);
      notices.push(['session_start', { sessionId: id, phase: session.phase || 'preliminares' }]); if (phaseChanged || !s.finishedSessions.length) notices.push(['phase_start', { sessionId: id, phase: session.phase || 'preliminares' }]);
      break;
    }
    case 'start_performance': case 'next': {
      requireContest(); requireSession();
      const { next } = neighbours(catalog, s); const id = action === 'next' ? next : idOf(input.performanceId || next || '');
      if (!id) fail(409, 'No quedan agrupaciones en esta sesión. Puedes finalizarla.', 'no_next');
      if (!sessionOrder(catalog, s, s.sessionId).includes(id)) fail(409, 'Esa actuación no pertenece a la sesión en marcha.');
      putOnStage(id); break;
    }
    case 'previous': {
      requireContest(); requireSession(); const { previous } = neighbours(catalog, s);
      if (!previous) fail(409, 'No hay ninguna agrupación anterior en esta sesión.');
      const mistaken = s.currentPerformanceId; if (mistaken) ops.push(['close_now', mistaken]);
      s.currentPerformanceId = previous; s.performanceStartedAt = now; s.status = 'live'; s.breakUntil = null; s.pausedFrom = null; if (s.automation) ops.push(['open', previous]); break;
    }
    case 'open_vote': {
      requireContest(); const id = input.performanceId ? idOf(input.performanceId) : s.currentPerformanceId; if (!id) fail(409, 'No hay ninguna agrupación en escena.'); perfOf(id);
      if (s.withdrawn.includes(id)) fail(409, 'Esa agrupación está marcada como baja.');
      ops.push(['open', id]); notices.push(['voting_open', { sessionId: s.sessionId, performanceId: id, groupId: perfOf(id).groupId }]); break;
    }
    case 'close_vote': {
      const id = input.performanceId ? idOf(input.performanceId) : s.currentPerformanceId; if (!id) fail(409, 'No hay ninguna votación seleccionada.'); perfOf(id); ops.push(['close_now', id]); break;
    }
    case 'break': {
      requireSession(); const minutes = Number(input.minutes ?? 15); if (!Number.isInteger(minutes) || minutes < 1 || minutes > 120) fail(400, 'El descanso debe durar entre 1 y 120 minutos.');
      graceClose(s.currentPerformanceId); s.status = 'break'; s.breakUntil = now + minutes * 60000; s.pausedFrom = null; break;
    }
    case 'resume': {
      if (s.status === 'paused') { s.status = s.pausedFrom && s.pausedFrom !== 'paused' ? s.pausedFrom : 'live'; s.pausedFrom = null; }
      else if (s.status === 'break') { s.status = 'live'; s.breakUntil = null; }
      else fail(409, 'El directo no está en pausa ni en descanso.');
      break;
    }
    case 'pause': { if (s.status === 'paused') fail(409, 'El directo ya está en pausa.'); s.pausedFrom = s.status; s.status = 'paused'; break; }
    case 'reorder': {
      const id = idOf(input.sessionId); const current = sessionOrder(catalog, s, id); const order = input.order;
      if (!Array.isArray(order) || order.length !== current.length || new Set(order).size !== order.length || order.some(x => !current.includes(x))) fail(400, 'El nuevo orden debe incluir todas las actuaciones de la sesión una sola vez.');
      s.order = { ...s.order, [id]: order }; break;
    }
    case 'withdraw': {
      const id = idOf(input.performanceId); perfOf(id); const withdrawn = input.withdrawn !== false;
      if (withdrawn && id === s.currentPerformanceId) fail(409, 'No puedes marcar como baja la agrupación que está en escena. Pasa antes a otra.');
      s.withdrawn = withdrawn ? [...new Set([...s.withdrawn, id])] : s.withdrawn.filter(x => x !== id); if (withdrawn) ops.push(['close_now', id]); break;
    }
    case 'finish_session': {
      requireSession(); graceClose(s.currentPerformanceId); const finished = s.sessionId;
      s.finishedSessions = [...new Set([...s.finishedSessions, finished])];
      Object.assign(s, { status: 'finished', currentPerformanceId: null, performanceStartedAt: null, breakUntil: null, pausedFrom: null });
      notices.push(['session_end', { sessionId: finished }]); break;
    }
    case 'automation': {
      if (typeof input.enabled !== 'boolean') fail(400, 'Indica si el automatismo está activado.'); s.automation = input.enabled;
      if (input.slotMinutes != null) { const m = Number(input.slotMinutes); if (!Number.isInteger(m) || m < 10 || m > 90) fail(400, 'La duración estimada por agrupación debe estar entre 10 y 90 minutos.'); s.slotMinutes = m; }
      if (input.autoCloseMinutes != null) { const m = Number(input.autoCloseMinutes); if (!Number.isInteger(m) || m < 0 || m > 120) fail(400, 'El cierre automático debe estar entre 0 y 120 minutos.'); s.autoCloseMinutes = m; }
      break;
    }
    case 'daily': {
      if (typeof input.enabled !== 'boolean') fail(400, 'Indica si la votación diaria está activada.'); s.dailyVoting = input.enabled;
      for (const [key, field] of [['openTime', 'dailyOpenTime'], ['closeTime', 'dailyCloseTime']]) if (input[key] != null) { if (!TIME.test(String(input[key]))) fail(400, 'Usa horas con el formato HH:MM.'); s[field] = String(input[key]); }
      if (s.dailyOpenTime === s.dailyCloseTime) fail(400, 'La hora de apertura y la de cierre no pueden coincidir.');
      break;
    }
    case 'notice': {
      s.notice = clean(String(input.text ?? ''), 160, 'el aviso', 0);
      if (input.delayMinutes != null) { const m = Number(input.delayMinutes); if (!Number.isInteger(m) || m < -120 || m > 240) fail(400, 'El retraso debe estar entre -120 y 240 minutos.'); s.delayMinutes = m; }
      break;
    }
    default: fail(400, 'Orden del directo no válida.');
  }
  const statements = db => ops.map(([kind, id, at]) => kind === 'open' ? openWindow(db, editionId, id, now) : kind === 'close_at' ? closeWindowAt(db, editionId, id, at, now) : kind === 'close_now' ? closeWindowNow(db, editionId, id, now) : closeAllNow(db, editionId, now));
  return { state: s, statements, notices };
}

async function adminView(db, catalog, extra = {}) {
  const [{ state, revision, updatedAt }, windows, log] = await Promise.all([readLive(db, catalog.edition.id), readWindows(db, catalog.edition.id), db.prepare('SELECT l.id,l.action,l.automatic,l.detail,l.created_at,u.name AS actor FROM live_log l LEFT JOIN users u ON u.id=l.actor_id WHERE l.edition_id=? ORDER BY l.id DESC LIMIT 40').bind(catalog.edition.id).all()]);
  const now = Date.now(); const view = publicLive(catalog, state, windows, revision, now);
  const ids = [view.previous?.performanceId, view.current?.performanceId].filter(Boolean);
  const counts = ids.length ? (await db.prepare(`SELECT performance_id,voting_type,COUNT(*) AS votes,AVG(CASE WHEN voting_type='Apto/No Apto' THEN apto*100 ELSE score END) AS average FROM votes WHERE edition_id=? AND performance_id IN (${ids.map(() => '?').join(',')}) GROUP BY performance_id,voting_type`).bind(catalog.edition.id, ...ids).all()).results : [];
  const tonight = state.sessionStartedAt ? (await db.prepare('SELECT COUNT(*) AS votes,COUNT(DISTINCT user_id) AS voters FROM votes WHERE edition_id=? AND created_at>=?').bind(catalog.edition.id, state.sessionStartedAt).first()) : { votes: 0, voters: 0 };
  return { live: state, revision, updatedAt, view, suggestions: suggestions(catalog, state, windows, now), preflight: await preflight(db, catalog, state), sessions: catalog.sessions.map(s => ({ ...sessionInfo(s, state), order: sessionOrder(catalog, state, s.id) })), counts, tonight, log: log.results.map(r => ({ id: r.id, action: r.action, automatic: !!r.automatic, actor: r.actor || null, detail: JSON.parse(r.detail), createdAt: r.created_at })), serverTime: now, ...extra };
}

export async function handleLive(request, env, ctx) {
  const { db, requireAdmin, loadCatalog } = ctx; const url = new URL(request.url); const method = request.method;
  if (url.pathname === '/api/live' && method === 'GET') {
    const catalog = await loadCatalog(db);
    return json(await getLiveState(db, catalog), 200, { 'Cache-Control': 'public, max-age=2', Vary: 'Accept-Encoding' });
  }
  if (url.pathname === '/api/admin/live' && method === 'GET') { await requireAdmin(request, db); return json(await adminView(db, await loadCatalog(db))); }
  if (url.pathname === '/api/admin/live' && method === 'POST') {
    const admin = await requireAdmin(request, db); const input = await bodyOf(request); const catalog = await loadCatalog(db);
    if (!Number.isInteger(input.revision)) fail(400, 'Falta la revisión del directo. Actualiza el panel.');
    const [{ state, revision }, windows] = await Promise.all([readLive(db, catalog.edition.id), readWindows(db, catalog.edition.id)]);
    if (input.revision !== revision) fail(409, 'El directo ha cambiado desde otro dispositivo. Revisa el estado actualizado antes de repetir la orden.', 'live_conflict');
    if (input.action === 'start_contest') {
      const check = await preflight(db, catalog, state); if (!check.ready) fail(409, 'La comprobación previa no se ha superado: ' + check.checks.filter(c => !c.ok && c.blocking).map(c => c.label).join(', ') + '.', 'preflight_failed');
      if (input.confirm !== 'INICIAR COAC 2027') fail(400, 'Confirma escribiendo INICIAR COAC 2027.', 'confirmation_required');
    }
    const now = Date.now(); const result = applyAction(catalog, state, windows, input, now);
    const saved = await db.prepare('INSERT INTO live_state(edition_id,state,revision,updated_by,updated_at) VALUES(?,?,1,?,?) ON CONFLICT(edition_id) DO UPDATE SET state=excluded.state,revision=live_state.revision+1,updated_by=excluded.updated_by,updated_at=excluded.updated_at WHERE live_state.revision=? RETURNING revision').bind(catalog.edition.id, JSON.stringify(result.state), admin.id, now, revision).first();
    if (!saved) fail(409, 'El directo ha cambiado desde otro dispositivo. Revisa el estado actualizado antes de repetir la orden.', 'live_conflict');
    const detail = { ...Object.fromEntries(Object.entries(input).filter(([k]) => !['revision', 'confirm'].includes(k))), sessionId: result.state.sessionId, currentPerformanceId: result.state.currentPerformanceId, status: result.state.status };
    const extra = [...result.statements(db), db.prepare('INSERT INTO live_log(edition_id,action,actor_id,automatic,detail,created_at) VALUES(?,?,?,?,?,?)').bind(catalog.edition.id, input.action, admin.id, input.suggestion ? 1 : 0, JSON.stringify(detail), now)];
    if (['start_contest', 'stop_contest'].includes(input.action)) {
      const { config, revision: configRevision } = await getConfig(db, catalog.edition.id); const before = config.stage; config.stage = input.action === 'start_contest' ? 'durante' : 'antes';
      extra.push(db.prepare('INSERT INTO module_settings(edition_id,config,revision,updated_at) VALUES(?,?,1,?) ON CONFLICT(edition_id) DO UPDATE SET config=excluded.config,revision=module_settings.revision+1,updated_at=excluded.updated_at').bind(catalog.edition.id, JSON.stringify(config), now));
      extra.push(audit(db, admin, input.action === 'start_contest' ? 'contest.start' : 'contest.stop', catalog.edition.id, { stage: before, contestStartedAt: state.contestStartedAt, configRevision }, { stage: config.stage, contestStartedAt: result.state.contestStartedAt }, input.action === 'start_contest' ? 'INICIAR COAC 2027 desde el panel del directo' : clean(String(input.reason || 'Detener el concurso desde el panel del directo'), 240, 'el motivo')));
    }
    await db.batch(extra); invalidatePublic(db);
    // Fija el histórico de las actuaciones afectadas para que el último tramo de votos quede registrado.
    for (const id of new Set([state.currentPerformanceId, result.state.currentPerformanceId, input.performanceId].filter(x => typeof x === 'string'))) {
      const perf = catalog.sessions.flatMap(x => x.performances).find(p => p.id === id); if (perf) await recordMetrics(db, catalog, id, perf.groupId, { force: true });
    }
    for (const [kind, payload] of result.notices) await announce(db, env, catalog, kind, payload, ctx.executionCtx);
    return json(await adminView(db, catalog, { ok: true }));
  }
  fail(404, 'No se ha encontrado esta operación.');
}

/** Para /api/votes: ¿está iniciado el concurso y abierta la ventana? Sirve para mensajes claros; el INSERT vuelve a comprobarlo. */
export async function voteGate(db, catalog, performanceIds, now = Date.now()) {
  const editionId = catalog.edition.id; const { state } = await readLive(db, editionId);
  if (state.dailyVoting) {
    const daily = performanceIds.filter(id => dailyOpened(catalog, state, id, now));
    const dailyOpenNow = performanceIds.some(id => dailyOpen(catalog, state, id, now));
    if (daily.length) return { started: true, daily: true, dailyOpenNow, opened: true, open: dailyOpenNow || (state.contestStartedAt ? (await manualGate(db, editionId, performanceIds)).open : false) };
  }
  if (!state.contestStartedAt) return { started: false, daily: false, dailyEnabled: state.dailyVoting, open: false, opened: false };
  return { started: true, daily: false, ...(await manualGate(db, editionId, performanceIds)) };
}
async function manualGate(db, editionId, performanceIds) {
  const list = (await db.prepare(`SELECT performance_id,opened_at,closes_at,closed_at FROM vote_windows WHERE edition_id=? AND performance_id IN (${performanceIds.map(() => '?').join(',')})`).bind(editionId, ...performanceIds).all()).results;
  return { opened: list.length > 0, open: list.some(w => windowOpen(w)) };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';
import demoCatalog from '../src/lib/demo-catalog.json' with { type: 'json' };

// Catálogo de ensayo aislado: misma estructura que la demo, marcado como edición real y con horarios alrededor de «ahora».
function rehearsalCatalog() {
  const catalog = structuredClone(demoCatalog); catalog.edition = { ...catalog.edition, id: 'ensayo-live', demo: false, notice: '' };
  const base = Date.now() - 60 * 60000;
  catalog.sessions.forEach((s, si) => s.performances.forEach((p, i) => { p.actTime = new Date(base + si * 86400000 + i * 40 * 60000).toISOString(); }));
  return catalog;
}
async function admin(f) { return f.call('/api/auth/register', 'POST', { email: 'admin@example.test', name: 'Administración', password: 'A-long-test-password-52' }, null, { 'oai-authenticated-user-email': 'owner@example.test' }); }
const full = { presentation: 10, pasodobles1: 10, pasodobles2: 10, cuples1: 10, cuples2: 10, estribillos1: 10, estribillos2: 10, popurri: 10, tipo: 8, impresionGeneral: 4 };

async function control(f, cookie, action, extra = {}) {
  const current = await f.call('/api/admin/live', 'GET', undefined, cookie);
  return f.call('/api/admin/live', 'POST', { action, revision: current.data.revision, ...extra }, cookie);
}

test('votes stay closed until INICIAR COAC 2027 and the start requires preflight and typed confirmation', async () => {
  const f = setup(rehearsalCatalog()); const owner = await admin(f); const fan = await f.register();
  const before = await f.call('/api/votes', 'POST', { performanceId: 'demo-p1', type: 'apto', score: 1 }, fan.cookie);
  assert.equal(before.status, 423); assert.equal(before.data.code, 'contest_not_started');
  const live = await f.call('/api/live'); assert.equal(live.status, 200); assert.equal(live.data.contest.started, false); assert.equal(live.data.contest.scheduleKnown, true); assert.ok(live.data.contest.startsAt); assert.match(live.headers.get('cache-control'), /public/);
  assert.equal((await f.call('/api/admin/live', 'GET', undefined, fan.cookie)).status, 403);
  assert.equal((await f.call('/api/admin/live', 'POST', { action: 'start_contest' }, owner.cookie)).status, 400);
  assert.equal((await control(f, owner.cookie, 'start_contest')).data.code, 'confirmation_required');
  assert.equal((await control(f, owner.cookie, 'start_session', { sessionId: 'demo-sesion-1' })).data.code, 'contest_not_started');
  const started = await control(f, owner.cookie, 'start_contest', { confirm: 'INICIAR COAC 2027' }); assert.equal(started.status, 200);
  assert.equal(started.data.view.contest.started, true); assert.equal((await f.call('/api/state')).data.competition.config.stage, 'durante');
  assert.ok((await f.call('/api/admin/audit', 'GET', undefined, owner.cookie)).data.entries.some(e => e.action === 'contest.start'));
  assert.equal((await control(f, owner.cookie, 'start_contest', { confirm: 'INICIAR COAC 2027' })).status, 409);
  f.DB.sqlite.close();
});

test('a demo edition cannot be started as the real contest', async () => {
  const f = setup(); const owner = await admin(f);
  const response = await control(f, owner.cookie, 'start_contest', { confirm: 'INICIAR COAC 2027' });
  assert.equal(response.status, 409); assert.equal(response.data.code, 'preflight_failed'); f.DB.sqlite.close();
});

test('a full night: session, stage changes, votes, corrections, grace close, break, reorder, withdrawal and finish', async () => {
  const f = setup(rehearsalCatalog()); const owner = await admin(f); const fan = await f.register(); const other = await f.register('other@example.test');
  await control(f, owner.cookie, 'start_contest', { confirm: 'INICIAR COAC 2027' });
  let r = await control(f, owner.cookie, 'start_session', { sessionId: 'demo-sesion-1' }); assert.equal(r.status, 200); assert.equal(r.data.view.status, 'live'); assert.equal(r.data.view.next.performanceId, 'demo-p1');
  r = await control(f, owner.cookie, 'next'); assert.equal(r.data.view.current.performanceId, 'demo-p1'); assert.equal(r.data.view.current.number, 1); assert.equal(r.data.view.current.vote.open, true);
  // Voto rápido y corrección dentro de la ventana: siempre una sola fila.
  assert.equal((await f.call('/api/votes', 'POST', { performanceId: 'demo-p1', type: 'apto', score: 1 }, fan.cookie)).status, 201);
  const fix = await f.call('/api/votes', 'POST', { performanceId: 'demo-p1', type: 'apto', score: 0 }, fan.cookie); assert.equal(fix.status, 200); assert.equal(fix.data.updated, true); assert.equal(fix.data.vote.apto, false);
  const burst = await Promise.all(Array.from({ length: 6 }, () => f.call('/api/votes', 'POST', { performanceId: 'demo-p1', type: 'apto', score: 1 }, other.cookie)));
  assert.ok(burst.every(x => x.status === 200 || x.status === 201)); assert.equal(f.DB.sqlite.prepare("SELECT COUNT(*) n FROM votes WHERE performance_id='demo-p1' AND voting_type='Apto/No Apto'").get().n, 2);
  // Jurado: límites validados en servidor y la puntuación la calcula el servidor.
  assert.equal((await f.call('/api/votes', 'POST', { performanceId: 'demo-p1', type: 'advanced', details: { ...full, tipo: 9 } }, fan.cookie)).status, 400);
  const jury = await f.call('/api/votes', 'POST', { performanceId: 'demo-p1', type: 'advanced', score: 1, details: full }, fan.cookie); assert.equal(jury.status, 201); assert.equal(jury.data.score, 100);
  assert.equal((await f.call('/api/votes', 'POST', { performanceId: 'demo-p1', type: 'advanced', details: { ...full, popurri: 2 } }, fan.cookie)).status, 200);
  assert.equal(f.DB.sqlite.prepare("SELECT COUNT(*) n FROM votes WHERE user_id=? AND performance_id='demo-p1'").get(fan.data.user.id).n, 2);
  // La siguiente aún no actúa: no se puede votar.
  assert.equal((await f.call('/api/votes', 'POST', { performanceId: 'demo-p2', type: 'apto', score: 1 }, fan.cookie)).data.code, 'vote_window_closed');
  // Cambio de agrupación: la anterior queda abierta durante la gracia; la nueva se abre sola.
  r = await control(f, owner.cookie, 'next'); assert.equal(r.data.view.current.performanceId, 'demo-p2'); assert.equal(r.data.view.previous.performanceId, 'demo-p1'); assert.equal(r.data.view.previous.vote.open, true); assert.ok(r.data.view.previous.vote.closesAt);
  assert.deepEqual(r.data.view.openPerformances.sort(), ['demo-p1', 'demo-p2']);
  f.DB.sqlite.prepare("UPDATE vote_windows SET closes_at=? WHERE performance_id='demo-p1'").run(Date.now() - 1000);
  assert.equal((await f.call('/api/votes', 'POST', { performanceId: 'demo-p1', type: 'apto', score: 1 }, fan.cookie)).status, 423);
  // Dos móviles a la vez: solo vale la primera orden.
  const state = await f.call('/api/admin/live', 'GET', undefined, owner.cookie);
  const twice = await Promise.all([1, 2].map(() => f.call('/api/admin/live', 'POST', { action: 'next', revision: state.data.revision }, owner.cookie)));
  assert.deepEqual(twice.map(x => x.status).sort(), [200, 409]);
  r = await f.call('/api/admin/live', 'GET', undefined, owner.cookie); assert.equal(r.data.view.current.performanceId, 'demo-p3');
  // Volver a la anterior: la equivocada se cierra en el acto.
  r = await control(f, owner.cookie, 'previous'); assert.equal(r.data.view.current.performanceId, 'demo-p2'); assert.equal(r.data.view.openPerformances.includes('demo-p3'), false);
  // Baja y orden: la baja se salta y no puede votarse.
  assert.equal((await control(f, owner.cookie, 'withdraw', { performanceId: 'demo-p2' })).status, 409);
  r = await control(f, owner.cookie, 'withdraw', { performanceId: 'demo-p3' }); assert.equal(r.data.view.next.performanceId, 'demo-p4'); assert.equal(r.data.view.lineup.find(x => x.performanceId === 'demo-p3').state, 'withdrawn');
  assert.equal((await control(f, owner.cookie, 'reorder', { sessionId: 'demo-sesion-1', order: ['demo-p1'] })).status, 400);
  r = await control(f, owner.cookie, 'withdraw', { performanceId: 'demo-p3', withdrawn: false });
  r = await control(f, owner.cookie, 'reorder', { sessionId: 'demo-sesion-1', order: ['demo-p1', 'demo-p2', 'demo-p4', 'demo-p3'] }); assert.equal(r.data.view.next.performanceId, 'demo-p4');
  // Descanso, retraso, pausa y reanudación.
  r = await control(f, owner.cookie, 'break', { minutes: 20 }); assert.equal(r.data.view.status, 'break'); assert.ok(r.data.view.breakUntil);
  r = await control(f, owner.cookie, 'notice', { text: 'La sesión va con 10 minutos de retraso', delayMinutes: 10 }); assert.equal(r.data.view.delayMinutes, 10); assert.equal((await f.call('/api/live')).data.notice, 'La sesión va con 10 minutos de retraso');
  r = await control(f, owner.cookie, 'resume'); assert.equal(r.data.view.status, 'live');
  r = await control(f, owner.cookie, 'pause'); assert.equal(r.data.view.status, 'paused'); r = await control(f, owner.cookie, 'resume'); assert.equal(r.data.view.status, 'live');
  // Votación manual.
  r = await control(f, owner.cookie, 'close_vote'); assert.equal(r.data.view.current.vote.open, false);
  r = await control(f, owner.cookie, 'open_vote'); assert.equal(r.data.view.current.vote.open, true);
  // Aguja de Oro: solo para agrupaciones que ya han actuado.
  assert.equal((await f.call('/api/votes', 'POST', { performanceId: 'aguja_demo-brujula', type: 'aguja', score: 8 }, fan.cookie)).status, 201);
  assert.equal((await f.call('/api/votes', 'POST', { performanceId: 'aguja_demo-papeles', type: 'aguja', score: 8 }, fan.cookie)).status, 423);
  // Fin de la sesión y siguiente jornada.
  await control(f, owner.cookie, 'next'); await control(f, owner.cookie, 'next');
  assert.equal((await control(f, owner.cookie, 'next')).data.code, 'no_next');
  r = await control(f, owner.cookie, 'finish_session'); assert.equal(r.data.view.status, 'finished'); assert.equal(r.data.view.current, null); assert.equal(r.data.view.nextSession.id, 'demo-sesion-2');
  assert.ok(r.data.log.length >= 10); assert.ok(r.data.tonight.votes >= 3);
  const events = f.DB.sqlite.prepare("SELECT type FROM integration_events WHERE type LIKE 'live.%'").all().map(x => x.type);
  for (const kind of ['live.contest_start', 'live.session_start', 'live.performance_start', 'live.voting_open', 'live.session_end']) assert.ok(events.includes(kind), kind);
  const pub = JSON.stringify((await f.call('/api/live')).data); assert.equal(pub.includes('fan@example.test'), false); assert.equal(pub.includes('admin@example.test'), false);
  f.DB.sqlite.close();
});

test('automation only suggests schedule changes and never moves the stage by itself', async () => {
  const f = setup(rehearsalCatalog()); const owner = await admin(f);
  await control(f, owner.cookie, 'start_contest', { confirm: 'INICIAR COAC 2027' });
  let r = await f.call('/api/admin/live', 'GET', undefined, owner.cookie); assert.equal(r.data.view.status, 'idle');
  const suggestion = r.data.suggestions.find(s => s.action === 'start_session'); assert.ok(suggestion); assert.equal(suggestion.params.sessionId, 'demo-sesion-1');
  r = await f.call('/api/admin/live', 'POST', { action: suggestion.action, ...suggestion.params, suggestion: suggestion.id, revision: r.data.revision }, owner.cookie); assert.equal(r.status, 200);
  assert.ok(r.data.suggestions.some(s => s.action === 'next')); assert.equal(r.data.view.current, null);
  r = await control(f, owner.cookie, 'automation', { enabled: false }); assert.deepEqual(r.data.suggestions, []);
  r = await control(f, owner.cookie, 'next'); assert.equal(r.data.view.current.vote.open, false);
  f.DB.sqlite.close();
});

test('jury scoring follows the official weights: 100 points maximum in every category', async () => {
  const { advancedVotingWithAutoCalculation } = await import('../src/ai/flows/advanced-voting-auto-calculation.ts');
  for (const groupType of ['Coro', 'Comparsa', 'Chirigota', 'Cuarteto']) assert.equal((await advancedVotingWithAutoCalculation({ ...full, groupType })).finalScore, 100, groupType);
  const zero = Object.fromEntries(Object.keys(full).map(k => [k, 0]));
  assert.equal((await advancedVotingWithAutoCalculation({ ...zero, groupType: 'Chirigota', cuples1: 10 })).finalScore, 18);
  assert.equal((await advancedVotingWithAutoCalculation({ ...zero, groupType: 'Comparsa', pasodobles1: 10 })).finalScore, 22);
  assert.equal((await advancedVotingWithAutoCalculation({ ...zero, groupType: 'Cuarteto', presentation: 10, pasodobles1: 10 })).finalScore, 44);
});

test('when the calendar only gives the session start, estimates spread by slots and only the next group is suggested', async () => {
  const catalog = rehearsalCatalog(); const start = Date.now() - 20 * 60000;
  for (const s of catalog.sessions) for (const p of s.performances) p.actTime = new Date(start + (s.id === 'demo-sesion-2' ? 86400000 : 0)).toISOString();
  const f = setup(catalog); const owner = await admin(f);
  await control(f, owner.cookie, 'start_contest', { confirm: 'INICIAR COAC 2027' }); await control(f, owner.cookie, 'start_session', { sessionId: 'demo-sesion-1' });
  let r = await control(f, owner.cookie, 'next');
  const times = r.data.view.lineup.map(l => Date.parse(l.estimatedAt)); assert.equal(new Set(times).size, times.length);
  assert.ok(times[1] - times[0] >= 30 * 60000 - 1000); assert.equal(r.data.suggestions.filter(s => s.action === 'next').length, 0);
  r = await control(f, owner.cookie, 'automation', { enabled: true, slotMinutes: 40 }); assert.equal(r.data.live.slotMinutes, 40);
  f.DB.sqlite.close();
});

test('a saved stage «durante» with voting switched on (as in production) stays pre-contest and closed until INICIAR COAC 2027', async () => {
  const f = setup(rehearsalCatalog()); const owner = await admin(f); const fan = await f.register();
  const config = (await f.call('/api/admin/modules', 'GET', undefined, owner.cookie)).data.config;
  assert.equal((await f.call('/api/admin/modules', 'PUT', { config: { ...config, stage: 'durante' }, expectedRevision: 0, reason: 'Valor heredado de producción' }, owner.cookie)).status, 200);
  const state = (await f.call('/api/state')).data; assert.equal(state.catalog.edition.votingOpen, true); assert.equal(state.competition.config.stage, 'antes'); assert.equal(state.live.contest.started, false);
  f.openVotes = undefined; // sin atajos: ninguna ventana abierta y concurso sin iniciar
  assert.equal((await f.call('/api/votes', 'POST', { performanceId: 'demo-p1', type: 'apto', score: 1 }, fan.cookie)).data.code, 'contest_not_started');
  assert.equal((await f.call('/api/votes', 'POST', { performanceId: 'aguja_demo-marea', type: 'aguja', score: 7 }, fan.cookie)).data.code, 'contest_not_started');
  await control(f, owner.cookie, 'start_contest', { confirm: 'INICIAR COAC 2027' }); assert.equal((await f.call('/api/state')).data.competition.config.stage, 'durante');
  await control(f, owner.cookie, 'stop_contest'); assert.equal((await f.call('/api/state')).data.competition.config.stage, 'antes');
  f.DB.sqlite.close();
});

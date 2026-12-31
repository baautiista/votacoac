import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';
import demo from '../src/lib/demo-catalog.json' with { type: 'json' };
import { adjustedScore, rankEntries, validateRankingSettings } from '../server/rankings.mjs';

const details = (value, extra = {}) => ({ groupType: 'Comparsa', presentation: value, pasodobles1: value, pasodobles2: value, cuples1: value, cuples2: value, estribillos1: value, estribillos2: value, popurri: value, tipo: 4, impresionGeneral: 2, ...extra });
async function admin(f) { const r = await f.call('/api/auth/register', 'POST', { email: 'admin@example.test', name: 'Administrador', password: 'A-long-test-password-52' }, null, { 'oai-authenticated-user-email': 'owner@example.test' }); assert.equal(r.status, 201); return r; }
async function publishConfig(f, cookie, change) { const current = await f.call('/api/admin/modules', 'GET', undefined, cookie); const config = structuredClone(current.data.config); change(config); const r = await f.call('/api/admin/modules', 'PUT', { config, expectedRevision: current.data.revision, reason: 'Configuración documentada de prueba' }, cookie); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data.config; }

/** Inserta votos directamente: las pruebas de rankings no dependen del flujo de voto, que tiene sus propias pruebas. */
function seed(f, list) {
  const sql = f.DB.sqlite; let n = 0;
  for (const v of list) {
    const user = v.user || `u-${++n}-${Math.random().toString(36).slice(2, 8)}`;
    sql.prepare('INSERT OR IGNORE INTO users(id,email,name,password_hash,recovery_hash,role,created_at) VALUES(?,?,?,?,?,?,?)').run(user, `${user}@example.test`, 'Prueba', 'x', 'x', 'user', 1);
    sql.prepare('INSERT INTO votes(id,user_id,edition_id,performance_id,group_id,group_name,category,voting_type,score,apto,details,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(crypto.randomUUID(), user, demo.edition.id, v.performance, v.group, v.group, v.category || 'Comparsa', v.type, v.score ?? 0, v.apto ?? null, v.details ? JSON.stringify(v.details) : null, Date.now());
  }
}
const many = (count, make) => Array.from({ length: count }, (_, i) => make(i));

test('bayesian adjustment keeps a two-vote group below one with thousands of votes', () => {
  const settings = { method: 'bayes', minVotes: 1, priorWeight: 20 };
  const { ranked, prior } = rankEntries([{ groupId: 'few', groupName: 'Pocos', votes: 2, total: 2 * 288 }, { groupId: 'many', groupName: 'Muchos', votes: 3000, total: 3000 * 250 }, { groupId: 'rest', groupName: 'Resto', votes: 3000, total: 3000 * 150 }], settings);
  assert.equal(Math.round(prior), 200);
  assert.deepEqual(ranked.map(e => e.groupId), ['many', 'few', 'rest'], 'dos votos perfectos no superan a miles de votos altos');
  assert.ok(ranked[1].adjusted < 210 && ranked[1].average === 288);
  assert.equal(adjustedScore(100, 10, 50, { method: 'media', priorWeight: 20 }), 100);
  assert.equal(adjustedScore(null, 0, 50, settings), null);
  assert.throws(() => validateRankingSettings({ method: 'otro' }));
  assert.throws(() => validateRankingSettings({ minVotes: 0 }));
  assert.deepEqual(validateRankingSettings(undefined), { method: 'bayes', minVotes: 10, priorWeight: 20 });
});

test('popular ranking separates small samples, shows vote counts, apto percentages and best sections', async () => {
  const f = setup();
  seed(f, [
    ...many(12, i => ({ performance: 'demo-p2', group: 'demo-brujula', type: 'Avanzado', score: 200, details: details(7) })),
    ...many(3, () => ({ performance: 'demo-p6', group: 'demo-papel', type: 'Avanzado', score: 280, details: details(10) })),
    ...many(10, i => ({ performance: 'demo-p2', group: 'demo-brujula', type: 'Apto/No Apto', apto: i < 7 ? 1 : 0 })),
    ...many(4, () => ({ performance: 'demo-p5', group: 'demo-miradores', category: 'Coro', type: 'Avanzado', score: 150, details: details(6, { groupType: 'Coro', pasodobles1: 9, pasodobles2: 8 }) })),
  ]);
  const advanced = (await f.call('/api/competition/rankings?type=advanced&category=Comparsa')).data;
  assert.deepEqual(advanced.entries.map(e => [e.groupId, e.position, e.votes]), [['demo-brujula', 1, 12]]);
  assert.deepEqual(advanced.insufficient.map(e => [e.groupId, e.position, e.votes]), [['demo-papel', null, 3]]);
  assert.equal(advanced.method.minVotes, 10); assert.match(advanced.method.description, /10 votos/);
  const pasodobles = advanced.sections.find(s => s.key === 'pasodobles'); assert.equal(pasodobles.entries[0].average, 7); assert.equal(pasodobles.pending, 1);
  assert.equal(advanced.sections.some(s => s.key === 'tangos'), false);

  const apto = (await f.call('/api/competition/rankings?type=apto&category=Comparsa')).data;
  assert.equal(apto.entries[0].aptoPct, 70); assert.equal(apto.entries[0].noAptoPct, 30); assert.equal(apto.entries[0].votes, 10);

  const owner = await admin(f); await publishConfig(f, owner.cookie, c => { c.rankings.minVotes = 2; });
  const coro = (await f.call('/api/competition/rankings?type=advanced&category=Coro')).data;
  assert.equal(coro.sections.find(s => s.key === 'tangos').entries[0].average, 8.5, 'en coros los dos primeros apartados del formulario actual son tangos');
  assert.equal(coro.sections.some(s => s.key === 'pasodobles'), false);
  const loosened = (await f.call('/api/competition/rankings?type=advanced&category=Comparsa')).data;
  const papel = loosened.entries.find(e => e.groupId === 'demo-papel');
  assert.equal(loosened.entries.length, 2); assert.equal(papel.average, 280); assert.ok(papel.adjusted < 230, 'con tres votos la media ajustada se acerca a la de la modalidad');
  f.DB.sqlite.close();
});

test('rankings filter by session and phase, compare with official results and the personal ranking', async () => {
  const catalog = structuredClone(demo); catalog.sessions[1].phase = 'cuartos';
  const f = setup(catalog); const owner = await admin(f); const fan = await f.register();
  await publishConfig(f, owner.cookie, c => { c.rankings.minVotes = 1; });
  const fanId = f.DB.sqlite.prepare('SELECT id FROM users WHERE email=?').get('fan@example.test').id;
  seed(f, [
    ...many(5, () => ({ performance: 'demo-p2', group: 'demo-brujula', type: 'Avanzado', score: 250, details: details(8) })),
    ...many(5, () => ({ performance: 'demo-p6', group: 'demo-papel', type: 'Avanzado', score: 150, details: details(5) })),
    { user: fanId, performance: 'demo-p6', group: 'demo-papel', type: 'Avanzado', score: 270, details: details(9) },
  ]);
  const session = (await f.call('/api/competition/rankings?type=advanced&category=Comparsa&session=demo-sesion-1')).data;
  assert.deepEqual(session.entries.map(e => e.groupId), ['demo-brujula']);
  const phase = (await f.call('/api/competition/rankings?type=advanced&category=Comparsa&phase=cuartos')).data;
  assert.deepEqual(phase.entries.map(e => e.groupId), ['demo-papel']);
  assert.equal((await f.call('/api/competition/rankings?type=advanced&category=Comparsa&phase=inventada')).status, 400);
  assert.equal((await f.call('/api/competition/rankings?type=otro')).status, 400);

  assert.equal((await f.call('/api/admin/results', 'PUT', { phase: 'cuartos', category: 'Comparsa', source: 'https://official.example.test/fallo', reason: 'Fallo verificado de prueba', confirmed: true, results: [{ groupId: 'demo-papel', position: null }] }, owner.cookie)).status, 200);
  const compared = (await f.call('/api/competition/rankings?type=advanced&category=Comparsa&phase=preliminares', 'GET', undefined, fan.cookie)).data;
  assert.equal(compared.comparison.phase, 'cuartos'); assert.equal(compared.comparison.size, 1); assert.equal(compared.comparison.matches, 0);
  assert.deepEqual(compared.entries.find(e => e.groupId === 'demo-brujula').official, []);
  const general = (await f.call('/api/competition/rankings?type=advanced&category=Comparsa', 'GET', undefined, fan.cookie)).data;
  assert.deepEqual(general.entries.find(e => e.groupId === 'demo-papel').official, [{ phase: 'cuartos', position: null }]);
  assert.equal(general.personal.length, 1); assert.equal(general.personal[0].mine, 270); assert.equal(general.personal[0].publicAverage, 170); assert.equal(general.personal[0].difference, 100);
  assert.equal((await f.call('/api/competition/rankings?type=advanced&category=Comparsa')).data.personal, null);
  assert.equal(JSON.stringify(general).includes('fan@example.test'), false);
  f.DB.sqlite.close();
});

test('quarter-final forecasts stay closed without a deadline, score passes and lock after the official decision', async () => {
  const f = setup(); const owner = await admin(f); const fan = await f.register();
  const pick = { Coro: [], Comparsa: ['demo-brujula', 'demo-papel'], Chirigota: [], Cuarteto: [] };
  assert.equal((await f.call('/api/competition/forecast', 'PUT', { phase: 'cuartos', selection: pick }, fan.cookie)).status, 423);
  await publishConfig(f, owner.cookie, c => { c.forecasts.cuartos.closesAt = new Date(Date.now() + 86400000).toISOString(); c.points.cuartos = 15; });
  assert.equal((await f.call('/api/competition/forecast', 'PUT', { phase: 'cuartos', selection: { ...pick, Cuarteto: ['demo-ensayo'] } }, fan.cookie)).status, 400, 'los cuartetos no disputan cuartos');
  assert.equal((await f.call('/api/competition/forecast', 'PUT', { phase: 'cuartos', selection: pick }, fan.cookie)).status, 200);
  assert.equal((await f.call('/api/admin/results', 'PUT', { phase: 'cuartos', category: 'Comparsa', source: 'https://official.example.test/fallo', reason: 'Fallo verificado de prueba', confirmed: true, results: [{ groupId: 'demo-brujula', position: null }] }, owner.cookie)).status, 200);
  const state = (await f.call('/api/state', 'GET', undefined, fan.cookie)).data.competition;
  assert.equal(state.windows.cuartos.open, false); assert.equal(state.personal.points, 15); assert.equal(state.personal.hits, 1);
  assert.equal((await f.call('/api/competition/forecast', 'PUT', { phase: 'cuartos', selection: pick }, fan.cookie)).status, 423);
  const history = (await f.call('/api/competition/history', 'GET', undefined, fan.cookie)).data.forecasts.find(h => h.phase === 'cuartos');
  assert.equal(history.picks, 2); assert.equal(history.hits, 1); assert.equal(history.accuracy, 50);
  f.DB.sqlite.close();
});

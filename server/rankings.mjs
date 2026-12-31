// Clasificaciones populares de VotaCOAC.
// Solo se leen agregados de la tabla votes; no se escriben votos ni se cambia su esquema.
import { publicCached } from './public-cache.mjs';
import { fail } from './http.mjs';
import { PHASES, rows } from './competition-core.mjs';

// Copia local para evitar depender del orden de evaluación entre módulos (competition-core importa este archivo).
const CATEGORIES = ['Coro', 'Comparsa', 'Chirigota', 'Cuarteto'];

export const RANKING_TYPES = { advanced: 'Avanzado', apto: 'Apto/No Apto', aguja: 'Aguja de Oro' };
export const RANKING_DEFAULTS = { method: 'bayes', minVotes: 10, priorWeight: 20 };
// El modo jurado puntúa sobre 100 en todas las modalidades (coeficientes de las bases).
export const scaleOf = type => type === 'aguja' ? 10 : 100;

/**
 * Apartados del repertorio que se pueden clasificar. Cada uno lista las claves de votes.details que lo forman.
 * `legacy` recoge las claves del formulario original: en coros los «pasodobles» son los tangos y en cuartetos
 * «presentation» es la parodia y «popurri» el tema libre. Las claves nuevas tienen prioridad si existen.
 */
export const SECTIONS = [
  { key: 'presentacion', label: 'Presentaciones', categories: ['Coro', 'Comparsa', 'Chirigota'], keys: ['presentation'] },
  { key: 'pasodobles', label: 'Pasodobles', categories: ['Comparsa', 'Chirigota'], keys: ['pasodobles1', 'pasodobles2'] },
  { key: 'tangos', label: 'Tangos', categories: ['Coro'], keys: ['tangos1', 'tangos2'], legacy: ['pasodobles1', 'pasodobles2'] },
  { key: 'cuples', label: 'Cuplés', categories: CATEGORIES, keys: ['cuples1', 'cuples2'] },
  { key: 'estribillos', label: 'Estribillos', categories: CATEGORIES, keys: ['estribillos1', 'estribillos2'] },
  { key: 'popurri', label: 'Popurrís', categories: ['Coro', 'Comparsa', 'Chirigota'], keys: ['popurri'] },
  { key: 'parodia', label: 'Parodias', categories: ['Cuarteto'], keys: ['parodia'], legacy: ['presentation'] },
  { key: 'temaLibre', label: 'Temas libres', categories: ['Cuarteto'], keys: ['temaLibre'], legacy: ['popurri'] },
];
const field = key => `CAST(json_extract(v.details,'$.${key}') AS REAL)`;
const meanOf = keys => `((${keys.map(k => `COALESCE(${field(k)},0)`).join('+')})/NULLIF(${keys.map(k => `(${field(k)} IS NOT NULL)`).join('+')},0))`;
const sectionExpression = section => section.legacy ? `COALESCE(${meanOf(section.keys)},${meanOf(section.legacy)})` : meanOf(section.keys);

/** Media bayesiana: acerca a la media de la modalidad las agrupaciones con pocos votos. */
export function adjustedScore(average, votes, prior, settings) {
  if (average == null || !votes) return null;
  if (settings.method !== 'bayes' || prior == null) return average;
  return (votes * average + settings.priorWeight * prior) / (votes + settings.priorWeight);
}

export function rankingSettings(config) { return { ...RANKING_DEFAULTS, ...(config?.rankings || {}) }; }

export function validateRankingSettings(input) {
  const value = { ...RANKING_DEFAULTS, ...(input || {}) };
  if (!['bayes', 'media'].includes(value.method)) fail(400, 'Revisa el criterio de la clasificación.');
  if (!Number.isInteger(value.minVotes) || value.minVotes < 1 || value.minVotes > 10000) fail(400, 'Revisa el mínimo de votos de la clasificación.');
  if (!Number.isFinite(value.priorWeight) || value.priorWeight < 0 || value.priorWeight > 10000) fail(400, 'Revisa el peso de la media de la modalidad.');
  return { method: value.method, minVotes: value.minVotes, priorWeight: Math.round(value.priorWeight) };
}

/** Agregados por actuación y tipo. Se cachean unos segundos como el resto de datos públicos. */
async function performanceAggregates(db, editionId) {
  return publicCached(db, 'ranking-aggregates:' + editionId, async () => {
    const totals = await rows(db.prepare(`SELECT v.performance_id,v.group_id,v.category,v.voting_type,COUNT(*) votes,SUM(CASE WHEN v.voting_type='Apto/No Apto' THEN v.apto*100 ELSE v.score END) total,SUM(CASE WHEN v.voting_type='Apto/No Apto' AND v.apto=1 THEN 1 ELSE 0 END) aptos
      FROM votes v LEFT JOIN account_moderation m ON m.user_id=v.user_id WHERE v.edition_id=? AND COALESCE(m.status,'active')<>'suspended' GROUP BY v.performance_id,v.group_id,v.voting_type`).bind(editionId));
    const sections = await rows(db.prepare(`SELECT v.performance_id,v.group_id,v.category,${SECTIONS.map(s => `SUM(${sectionExpression(s)}) ${s.key}_total,COUNT(${sectionExpression(s)}) ${s.key}_votes`).join(',')}
      FROM votes v LEFT JOIN account_moderation m ON m.user_id=v.user_id WHERE v.edition_id=? AND v.voting_type='Avanzado' AND v.details IS NOT NULL AND COALESCE(m.status,'active')<>'suspended' GROUP BY v.performance_id,v.group_id`).bind(editionId));
    return { totals, sections };
  });
}

const PHASE_AFTER = { preliminares: 'cuartos', cuartos: 'semifinales', semifinales: 'final' };

/** Actuaciones incluidas por el filtro. null significa todas (clasificación general). */
export function performanceFilter(catalog, { phase = '', session = '' } = {}) {
  if (phase && !PHASES.includes(phase)) fail(400, 'Fase no válida.');
  if (session && !catalog.sessions.some(s => s.id === session)) fail(400, 'Sesión no válida.');
  if (!phase && !session) return null;
  const ids = new Set();
  for (const s of catalog.sessions) {
    if (session && s.id !== session) continue;
    if (phase && (s.phase || 'preliminares') !== phase) continue;
    for (const p of s.performances) ids.add(p.id);
  }
  return ids;
}

function combine(list, key = 'groupId') {
  const map = new Map();
  for (const row of list) { const entry = map.get(row[key]) || { ...row, votes: 0, total: 0, aptos: 0 }; entry.votes += row.votes; entry.total += row.total; entry.aptos += row.aptos || 0; map.set(row[key], entry); }
  return [...map.values()];
}

/** Ordena con el criterio configurado y separa las agrupaciones que no llegan al mínimo de votos. */
export function rankEntries(list, settings) {
  const votes = list.reduce((sum, e) => sum + e.votes, 0);
  const prior = votes ? list.reduce((sum, e) => sum + e.total, 0) / votes : null;
  const scored = list.map(e => { const average = e.votes ? e.total / e.votes : null; return { ...e, average, adjusted: adjustedScore(average, e.votes, prior, settings), eligible: e.votes >= settings.minVotes }; });
  const order = (a, b) => (b.adjusted ?? -1) - (a.adjusted ?? -1) || b.votes - a.votes || String(a.groupName).localeCompare(String(b.groupName), 'es');
  const ranked = scored.filter(e => e.eligible).sort(order).map((e, i) => ({ ...e, position: i + 1 }));
  const insufficient = scored.filter(e => !e.eligible).sort((a, b) => b.votes - a.votes || order(a, b)).map(e => ({ ...e, position: null }));
  return { ranked, insufficient, prior };
}

const round = (n, digits = 2) => n == null ? null : Math.round(n * 10 ** digits) / 10 ** digits;
const publicEntry = (e, type) => ({ position: e.position, groupId: e.groupId, groupName: e.groupName, category: e.category, average: round(e.average), adjusted: round(e.adjusted), votes: e.votes, ...(type === 'apto' ? { aptoPct: round(e.aptos / e.votes * 100, 1), noAptoPct: round((e.votes - e.aptos) / e.votes * 100, 1) } : {}) });

export async function popularRankings(db, catalog, config, query, user) {
  const type = query.type || 'advanced'; if (!Object.hasOwn(RANKING_TYPES, type)) fail(400, 'Tipo de clasificación no válido.');
  const category = query.category || 'Comparsa'; if (!CATEGORIES.includes(category)) fail(400, 'Modalidad no válida.');
  const settings = rankingSettings(config); const filter = type === 'aguja' ? null : performanceFilter(catalog, query);
  const groups = new Map(catalog.groups.map(g => [g.id, g]));
  const accept = row => row.category === category && groups.has(row.group_id) && (!filter || filter.has(row.performance_id));
  const { totals, sections } = await performanceAggregates(db, catalog.edition.id);
  const label = g => groups.get(g)?.name || g;
  const base = combine(totals.filter(r => r.voting_type === RANKING_TYPES[type] && accept(r)).map(r => ({ groupId: r.group_id, groupName: label(r.group_id), category, votes: r.votes, total: r.total, aptos: r.aptos })));
  const { ranked, insufficient, prior } = rankEntries(base, settings);

  const bestSections = type !== 'advanced' ? [] : SECTIONS.filter(s => s.categories.includes(category)).map(section => {
    const list = combine(sections.filter(accept).map(r => ({ groupId: r.group_id, groupName: label(r.group_id), category, votes: r[section.key + '_votes'] || 0, total: r[section.key + '_total'] || 0 })).filter(e => e.votes));
    const result = rankEntries(list, settings);
    return { key: section.key, label: section.label, max: 10, entries: result.ranked.slice(0, 10).map(e => publicEntry(e, type)), pending: result.insufficient.length };
  });

  const official = await rows(db.prepare('SELECT phase,group_id,position,source FROM official_results WHERE edition_id=? AND category=? ORDER BY phase,position,group_id').bind(catalog.edition.id, category));
  const officialByGroup = {}; for (const r of official) (officialByGroup[r.group_id] ||= []).push({ phase: r.phase, position: r.position });
  const published = PHASES.filter(p => official.some(r => r.phase === p));
  const comparePhase = query.phase ? PHASE_AFTER[query.phase] || (query.phase === 'final' ? 'final' : null) : published.at(-1) || null;
  let comparison = null;
  if (comparePhase && published.includes(comparePhase) && type !== 'aguja') {
    const results = official.filter(r => r.phase === comparePhase);
    const top = new Set(ranked.slice(0, results.length).map(e => e.groupId));
    comparison = { phase: comparePhase, size: results.length, matches: results.filter(r => top.has(r.group_id)).length, source: results[0]?.source || '', results: results.map(r => ({ groupId: r.group_id, groupName: label(r.group_id), position: r.position, popularPosition: ranked.find(e => e.groupId === r.group_id)?.position ?? null })) };
  }

  let personal = null;
  if (user) {
    const mine = await rows(db.prepare('SELECT performance_id,group_id,category,score,apto FROM votes WHERE user_id=? AND edition_id=? AND voting_type=? AND category=?').bind(user.id, catalog.edition.id, RANKING_TYPES[type], category));
    const own = combine(mine.filter(accept).map(r => ({ groupId: r.group_id, groupName: label(r.group_id), category, votes: 1, total: type === 'apto' ? (r.apto ? 100 : 0) : r.score, aptos: r.apto ? 1 : 0 })));
    const everyone = new Map([...ranked, ...insufficient].map(e => [e.groupId, e]));
    personal = own.map(e => ({ groupId: e.groupId, groupName: e.groupName, mine: round(e.total / e.votes), publicAverage: round(everyone.get(e.groupId)?.average), publicPosition: everyone.get(e.groupId)?.position ?? null, votes: everyone.get(e.groupId)?.votes || 0 }))
      .map(e => ({ ...e, difference: e.publicAverage == null ? null : round(e.mine - e.publicAverage) }))
      .sort((a, b) => b.mine - a.mine || a.groupName.localeCompare(b.groupName, 'es')).map((e, i) => ({ ...e, myPosition: i + 1 }));
  }

  const sessions = catalog.sessions.map(s => ({ id: s.id, name: s.name, date: s.date, phase: s.phase || 'preliminares' }));
  return {
    type, category, phase: query.phase || '', session: query.session || '', max: scaleOf(type, category),
    method: { ...settings, prior: round(prior), description: settings.method === 'bayes' ? `Media ajustada: cada agrupación suma ${settings.priorWeight} votos «virtuales» con la media de su modalidad. Así unas pocas valoraciones no superan a miles. Para entrar en la clasificación hacen falta al menos ${settings.minVotes} votos.` : `Media simple de los votos. Para entrar en la clasificación hacen falta al menos ${settings.minVotes} votos.` },
    entries: ranked.map(e => ({ ...publicEntry(e, type), official: officialByGroup[e.groupId] || [] })),
    insufficient: insufficient.map(e => ({ ...publicEntry(e, type), official: officialByGroup[e.groupId] || [] })),
    sections: bestSections, comparison, publishedPhases: published, sessions, personal,
    votes: base.reduce((sum, e) => sum + e.votes, 0),
  };
}

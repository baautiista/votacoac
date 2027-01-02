import { fail } from './http.mjs';

// Builds the official catalogue shipped with this version on top of the saved one: official names, order and
// sessions win; the edition switches, photos and fields edited in administration, and sessions of later phases are kept.
export function mergeOfficialCatalog(current, baseCatalog) {
  const base = structuredClone(baseCatalog);
  if (current.edition.id !== base.edition.id) fail(409, 'El catálogo guardado pertenece a otra edición.');
  const saved = new Map(current.groups.map(g => [g.id, g]));
  const groups = base.groups.map(g => { const old = saved.get(g.id) || {}; const keep = f => (g[f] || '').trim() ? g[f] : (old[f] || ''); return { ...g, author: keep('author'), locality: keep('locality'), director: keep('director'), description: keep('description'), imageUrl: keep('imageUrl') }; });
  const officialIds = new Set(base.sessions.map(s => s.id));
  const later = current.sessions.filter(s => !officialIds.has(s.id) && s.phase && s.phase !== 'preliminares' && s.performances.every(p => groups.some(g => g.id === p.groupId)));
  return { edition: { ...current.edition }, groups, sessions: [...base.sessions, ...later] };
}
export async function officialCatalogPreview(db, current, baseCatalog) {
  const catalog = mergeOfficialCatalog(current, baseCatalog); const editionId = current.edition.id; const next = new Map(catalog.groups.map(g => [g.id, g]));
  const withdrawn = [];
  for (const g of current.groups.filter(g => !next.has(g.id))) {
    const like = `%"${g.id}"%`;
    const [votes, favorites, predictions, forecasts, support] = await db.batch([
      db.prepare('SELECT COUNT(*) AS count FROM votes WHERE edition_id=? AND group_id=?').bind(editionId, g.id),
      db.prepare('SELECT COUNT(*) AS count FROM favorites WHERE edition_id=? AND group_id=?').bind(editionId, g.id),
      db.prepare('SELECT COUNT(*) AS count FROM predictions WHERE edition_id=? AND selection LIKE ?').bind(editionId, like),
      db.prepare('SELECT COUNT(*) AS count FROM phase_forecasts WHERE edition_id=? AND selection LIKE ?').bind(editionId, like),
      db.prepare('SELECT COUNT(*) AS count FROM precontest_support WHERE edition_id=? AND group_id=?').bind(editionId, g.id),
    ]);
    const references = { votes: votes.results[0].count, favorites: favorites.results[0].count, predictions: predictions.results[0].count, forecasts: forecasts.results[0].count, support: support.results[0].count };
    withdrawn.push({ id: g.id, name: g.name, category: g.category, references, total: Object.values(references).reduce((a, b) => a + b, 0) });
  }
  const changed = (a, b, f) => (a[f] || '') !== (b[f] || '');
  const renamed = [], recategorized = [], authors = [];
  for (const g of current.groups) { const n = next.get(g.id); if (!n) continue; if (changed(g, n, 'name')) renamed.push({ id: g.id, from: g.name, to: n.name }); if (changed(g, n, 'category')) recategorized.push({ id: g.id, name: n.name, from: g.category, to: n.category }); if (changed(g, n, 'author')) authors.push({ id: g.id, name: n.name, from: g.author || '', to: n.author || '' }); }
  const added = catalog.groups.filter(g => !current.groups.some(c => c.id === g.id)).map(g => ({ id: g.id, name: g.name, category: g.category }));
  const sig = c => JSON.stringify(c.sessions.map(s => [s.id, s.phase || 'preliminares', s.date, s.time, s.performances.map(p => [p.id, p.groupId, new Date(p.actTime).toISOString()])]));
  const sessionsChanged = sig(current) !== sig(catalog);
  const upToDate = !withdrawn.length && !renamed.length && !recategorized.length && !authors.length && !added.length && !sessionsChanged;
  return { upToDate, groups: catalog.groups.length, sessions: catalog.sessions.length, withdrawn, referencedWithdrawn: withdrawn.some(w => w.total > 0), renamed, recategorized, authors, added, sessionsChanged, catalog };
}

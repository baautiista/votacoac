#!/usr/bin/env node
// Reads a backup downloaded from the admin panel (GET /api/admin/backup) and lists every personal
// record that still points to a group that the new catalogue removes. Works offline on the file.
//   node rehearsal/check-removed-groups.mjs copia.json [--catalog src/lib/catalogue-2027.json]
import { readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) { console.error('Uso: node rehearsal/check-removed-groups.mjs copia.json [--catalog src/lib/catalogue-2027.json]'); process.exit(2); }
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const backup = JSON.parse(readFileSync(file, 'utf8'));
const next = JSON.parse(readFileSync(arg('catalog', 'src/lib/catalogue-2027.json'), 'utf8'));
const saved = (backup.settings || []).find(s => s.key === 'catalog');
const current = saved ? JSON.parse(saved.value) : null;
if (!current) { console.log('La copia no tiene catálogo guardado: producción usa el del código y no hay nada que migrar.'); process.exit(0); }
const keep = new Set(next.groups.map(g => g.id));
const removed = current.groups.filter(g => !keep.has(g.id));
console.log(`Catálogo publicado: ${current.groups.length} agrupaciones · nuevo: ${next.groups.length} · retiradas: ${removed.length}`);
for (const g of removed) console.log(`  - ${g.id} ${g.name} (${g.category})`);
const ids = new Set(removed.map(g => g.id)); const hits = [];
const table = name => backup[name] || backup.tables?.[name] || [];
const scan = (name, pick) => { for (const row of table(name)) for (const id of pick(row)) if (ids.has(id)) hits.push({ table: name, groupId: id, user: String(row.user_id || '').slice(0, 8) }); };
const selectionIds = value => { try { const s = typeof value === 'string' ? JSON.parse(value) : value; return Object.values(s || {}).flat(); } catch { return []; } };
scan('favorites', r => [r.group_id]);
scan('votes', r => [r.group_id]);
scan('predictions', r => selectionIds(r.selection));
scan('phase_forecasts', r => selectionIds(r.selection));
scan('official_results', r => [r.group_id]);
scan('precontest_support', r => [r.group_id]);
if (!hits.length) { console.log('\nNingún favorito, voto, quiniela, pronóstico ni resultado apunta a las agrupaciones retiradas. Se puede cargar el catálogo nuevo.'); process.exit(0); }
const byTable = {}; for (const h of hits) byTable[h.table] = (byTable[h.table] || 0) + 1;
console.log(`\n${hits.length} registros apuntan a agrupaciones retiradas:`, byTable);
for (const h of hits.slice(0, 50)) console.log(`  ${h.table} · ${h.groupId} · usuario ${h.user}…`);
console.log('\nDecide con Miguel si se mantienen ocultas o se retiran antes de cargar el catálogo nuevo.');
process.exit(1);

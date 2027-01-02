// Rehearsal schedule. With an official calendar in the catalogue it reuses that order and only shifts
// the dates. Without one, the fallback below is NOT the official COAC 2027 order: it only spreads the real participant
// list over plausible nights so the rehearsal has the same size and shape as the contest.
const SLOT_MINUTES = { Comparsa: 42, Chirigota: 40, Coro: 40, Cuarteto: 38 };
const PER_NIGHT = 8;

function interleave(groups) {
  const byCat = {}; for (const g of groups) (byCat[g.category] ||= []).push(g);
  const order = ['Comparsa', 'Chirigota', 'Coro', 'Comparsa', 'Chirigota', 'Cuarteto', 'Comparsa', 'Chirigota'];
  const out = []; let i = 0;
  while (out.length < groups.length) { const cat = order[i++ % order.length]; if (byCat[cat]?.length) out.push(byCat[cat].shift()); else { const any = Object.values(byCat).find(l => l.length); if (any) out.push(any.shift()); } }
  return out;
}

export function rehearsalCatalog(base, firstStart = Date.now()) {
  const groups = base.groups.map(g => ({ ...g }));
  const official = base.sessions.filter(s => s.performances?.length);
  if (official.length) {
    // Official order: keep sessions, groups and order; move the whole calendar so night 1 starts at firstStart.
    const first = Math.min(...official.flatMap(s => s.performances.map(p => Date.parse(p.actTime))));
    const shift = firstStart - first;
    const sessions = base.sessions.map(s => ({ ...s, name: `${s.name} (ensayo)`, performances: s.performances.map(p => ({ ...p, actTime: new Date(Date.parse(p.actTime) + shift).toISOString() })) }));
    return { ...structuredClone(base), edition: { ...base.edition, name: 'COAC 2027 · ENSAYO', demo: false, votingOpen: base.edition.votingOpen, notice: 'Entorno privado de ensayo. Orden oficial con horarios desplazados.' }, groups, sessions };
  }
  const ordered = interleave(groups);
  const sessions = []; const day = 86400000;
  for (let n = 0; n * PER_NIGHT < ordered.length; n++) {
    const start = firstStart + n * day; let t = start;
    const performances = ordered.slice(n * PER_NIGHT, (n + 1) * PER_NIGHT).map((g, i) => { const p = { id: `ens-p${n + 1}-${i + 1}`, groupId: g.id, actTime: new Date(t).toISOString() }; t += SLOT_MINUTES[g.category] * 60000 + (i === 3 ? 20 * 60000 : 0); return p; });
    const d = new Date(start);
    sessions.push({ phase: 'preliminares', id: `ens-preliminar-${n + 1}`, name: `Preliminar ${n + 1} (ensayo)`, location: 'Gran Teatro Falla', date: d.toISOString().slice(0, 10), time: d.toISOString().slice(11, 16) + ' UTC', performances });
  }
  const later = (phase, label, count, offsetDays) => Array.from({ length: count }, (_, i) => { const d = new Date(firstStart + (offsetDays + i) * day); return { phase, id: `ens-${phase}-${i + 1}`, name: `${label} ${i + 1} (ensayo)`, location: 'Gran Teatro Falla', date: d.toISOString().slice(0, 10), time: d.toISOString().slice(11, 16) + ' UTC', performances: [] }; });
  const nPre = sessions.length;
  sessions.push(...later('cuartos', 'Cuartos', 6, nPre + 1), ...later('semifinales', 'Semifinal', 3, nPre + 8), ...later('final', 'Gran Final', 1, nPre + 12));
  return { edition: { ...base.edition, name: 'COAC 2027 · ENSAYO', demo: false, votingOpen: true, notice: 'Entorno privado de ensayo. Orden y horarios ficticios.' }, groups, sessions };
}

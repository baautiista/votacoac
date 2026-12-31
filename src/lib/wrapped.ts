// Carnaval Wrapped: resumen de la temporada de cada persona, calculado SOLO con sus propios votos.
import type { GroupCategory, PersonalVote } from './types';
import { categoryOrder } from './design';

export interface WrappedPick { name: string; category: GroupCategory; value: number }
export interface WrappedSummary {
  total: number;              // votos emitidos (todas las formas)
  groups: number;             // agrupaciones distintas votadas
  days: number;               // noches distintas en las que votó (hora de Madrid)
  aptos: number; noAptos: number; jury: number; aguja: number;
  aptoRate: number | null;    // % de aptos sobre sus votos Apto/No apto
  favoriteCategory: { category: GroupCategory; count: number } | null;
  byCategory: { category: GroupCategory; count: number }[]; // agrupaciones distintas valoradas por modalidad
  top: WrappedPick[];         // sus tres mejores notas de jurado (sobre 10)
  strictest: WrappedPick | null; // su nota de jurado más baja
  needle: WrappedPick | null; // el tipo que más puntuó en la Aguja de Oro
  firstVote: number | null; lastVote: number | null;
  persona: { title: string; text: string };
}

const madridDay = (ms: number) => new Date(ms).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' });

/** `toTen` convierte una puntuación del modo jurado en una nota sobre 10 de su modalidad. */
export function buildWrapped(votes: PersonalVote[], toTen: (score: number, category: GroupCategory) => number = s => s): WrappedSummary {
  const aptoVotes = votes.filter(v => v.votingType === 'Apto/No Apto');
  const juryVotes = votes.filter(v => v.votingType === 'Avanzado' || v.votingType === 'Normal');
  const needleVotes = votes.filter(v => v.votingType === 'Aguja de Oro');
  const aptos = aptoVotes.filter(v => v.apto).length;
  const byCategory = categoryOrder.map(category => ({ category, count: new Set(votes.filter(v => v.category === category).map(v => v.groupId || v.groupName)).size })).filter(c => c.count > 0).sort((a, b) => b.count - a.count);
  // Una nota por agrupación: si hay varias, la más reciente.
  const latest = new Map<string, PersonalVote>();
  for (const v of juryVotes) { const key = v.groupId || v.groupName; const prev = latest.get(key); if (!prev || (v.updatedAt ?? v.createdAt ?? 0) >= (prev.updatedAt ?? prev.createdAt ?? 0)) latest.set(key, v); }
  const scored = [...latest.values()].map(v => ({ name: v.groupName, category: v.category, value: toTen(v.score ?? 0, v.category) })).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'es'));
  const needle = needleVotes.map(v => ({ name: v.groupName, category: v.category, value: v.score ?? 0 })).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'es'))[0] ?? null;
  const times = votes.map(v => v.createdAt).filter((t): t is number => typeof t === 'number' && Number.isFinite(t)).sort((a, b) => a - b);
  const aptoRate = aptoVotes.length ? Math.round((aptos / aptoVotes.length) * 100) : null;
  const average = scored.length ? scored.reduce((s, p) => s + p.value, 0) / scored.length : null;
  return {
    total: votes.length,
    groups: new Set(votes.map(v => v.groupId || v.groupName)).size,
    days: new Set(times.map(madridDay)).size,
    aptos, noAptos: aptoVotes.length - aptos, jury: juryVotes.length, aguja: needleVotes.length, aptoRate,
    favoriteCategory: byCategory[0] ?? null, byCategory,
    top: scored.slice(0, 3),
    strictest: scored.length > 1 ? scored[scored.length - 1] : null,
    needle,
    firstVote: times[0] ?? null, lastVote: times[times.length - 1] ?? null,
    persona: personaOf(aptoRate, average, juryVotes.length, votes.length),
  };
}

function personaOf(aptoRate: number | null, average: number | null, jury: number, total: number) {
  if (jury >= 3 && jury >= total / 2) return { title: 'Jurado de oficio', text: 'Libreta en mano, puntuando cada pasodoble y cada cuplé.' };
  if (aptoRate !== null && aptoRate >= 75) return { title: 'Corazón de Falla', text: 'Para ti, casi todo el que sale al escenario se merece pasar.' };
  if (aptoRate !== null && aptoRate <= 40) return { title: 'Paladar exigente', text: 'No regalas un apto: el que lo consigue, se lo ha ganado.' };
  if (average !== null && average >= 7.5) return { title: 'Público entregado', text: 'Tus notas cantan: este concurso te ha hecho disfrutar.' };
  return { title: 'Aficionado de ley', text: 'Ni regalas ni castigas: escuchas y votas con criterio.' };
}

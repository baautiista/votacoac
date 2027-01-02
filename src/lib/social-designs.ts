// Plantillas de contenido para redes de VotaCOAC y Carnavalinense.
// Cada plantilla convierte los datos reales de la web en un DesignSpec y un texto sugerido.
import type { AppState } from './api';
import type { GroupCategory, Group, RankingEntry } from './types';
import type { OfficialResult } from './competition';
import { categoryDesign, categoryOrder } from './design';
import { buildWrapped } from './wrapped';
import { brand, type DesignBlock, type DesignRow, type DesignSpec } from './social-render';

export const SITE = 'votacoac.es';
const TAGS = '#COAC2027 #CarnavalDeCádiz #VotaCOAC';
const SIGN = `Vota y consulta todo en ${SITE} 🎭\n📲 Con @carnavalinense`;
export const POPULAR_NOTE = 'Veredicto popular de VotaCOAC · No es el fallo oficial del jurado';

export type DesignNeed = 'session' | 'performance' | 'category' | 'phase';
export interface RepertoireEntry { groupId: string; section: string; average: number; count: number }
export interface SocialContext {
  state: AppState;
  sessionId: string;
  performanceId: string;
  category: GroupCategory | 'Todas';
  phase: string;
  official: OfficialResult[];
  repertoire: RepertoireEntry[];
}
export interface SocialDesign { id: string; name: string; description: string; needs: DesignNeed[]; build: (ctx: SocialContext) => { spec: DesignSpec; caption: string; filename: string } }

const phaseNames: Record<string, string> = { preliminares: 'Preliminares', cuartos: 'Cuartos de final', semifinales: 'Semifinales', final: 'Gran Final' };
const nextPhase: Record<string, string> = { preliminares: 'cuartos', cuartos: 'semifinales', semifinales: 'final', final: 'final' };
const slug = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'votacoac';
const one = (n: number, digits = 1) => n.toLocaleString('es-ES', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const votes = (n: number) => `${n.toLocaleString('es-ES')} ${n === 1 ? 'voto' : 'votos'}`;
export const madridTime = (iso: string) => { const d = new Date(iso); return Number.isFinite(d.getTime()) ? d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }) : ''; };
const catColor = (cat?: GroupCategory) => cat ? categoryDesign[cat].color : brand.blue;
const tagOf = (cat?: GroupCategory | 'Todas') => cat && cat !== 'Todas' ? ` #${categoryDesign[cat].plural}` : '';

function sessionOf(ctx: SocialContext) { return ctx.state.catalog.sessions.find(s => s.id === ctx.sessionId) || ctx.state.catalog.sessions[0]; }
function performancesOf(ctx: SocialContext, sessionId = ctx.sessionId) {
  const session = ctx.state.catalog.sessions.find(s => s.id === sessionId); if (!session) return [];
  return session.performances.map((p, index) => ({ ...p, index, group: ctx.state.catalog.groups.find(g => g.id === p.groupId) })).filter((p): p is typeof p & { group: Group } => !!p.group);
}
function performanceOf(ctx: SocialContext) {
  for (const session of ctx.state.catalog.sessions) { const list = performancesOf(ctx, session.id); const found = list.find(p => p.id === ctx.performanceId); if (found) return { session, performance: found, total: list.length }; }
  return null;
}
// Nota del jurado popular sobre 10: cada modalidad tiene un máximo distinto, así que se normaliza para poder compararlas.
// El máximo se calcula con la misma fórmula del modo jurado (si cambia la fórmula, cambia también aquí).
const scale: Partial<Record<GroupCategory, number>> = {};
export async function loadScoreScale() {
  if (Object.keys(scale).length) return;
  const { AdvancedVotingInputSchema, advancedVotingWithAutoCalculation } = await import('@/ai/flows/advanced-voting-auto-calculation');
  const shape = AdvancedVotingInputSchema.shape as Record<string, { maxValue?: number | null }>;
  const top = Object.fromEntries(Object.entries(shape).filter(([k]) => k !== 'groupType').map(([k, v]) => [k, v.maxValue ?? 10]));
  for (const cat of categoryOrder) scale[cat] = (await advancedVotingWithAutoCalculation({ ...top, groupType: cat } as Parameters<typeof advancedVotingWithAutoCalculation>[0])).finalScore;
}
/** Convierte una media del modo jurado en una nota sobre 10 de su modalidad. */
export const outOfTen = (value: number, cat?: GroupCategory) => { const max = cat ? scale[cat] : undefined; return max ? (value / max) * 10 : value; };
const minVotes = (ctx: SocialContext) => Math.max(1, ctx.state.competition?.config.traffic.minVotes ?? 5);
/** Métrica popular de una actuación: nota del jurado popular y porcentaje de aptos. */
function metricOf(ctx: SocialContext, performanceId: string) {
  const m = ctx.state.competition?.metrics?.[performanceId];
  return { advanced: m?.advanced ?? null, apto: m?.apto ?? null, aguja: m?.aguja ?? null, total: (m?.advanced?.count ?? 0) + (m?.apto?.count ?? 0) + (m?.aguja?.count ?? 0) };
}
/**
 * Clasificación popular: solo cuentan agrupaciones con el mínimo de votos configurado.
 * Usa la nota del jurado popular (sobre la puntuación máxima de su modalidad) y, si no hay, el porcentaje de aptos.
 */
function popularRanking(ctx: SocialContext, category?: GroupCategory): RankingEntry[] {
  const floor = minVotes(ctx); const known = new Set(ctx.state.catalog.groups.map(g => g.id));
  const pick = (list: RankingEntry[], norm: boolean) => list.filter(r => (!category || r.category === category) && r.voteCount >= floor && (!r.groupId || known.has(r.groupId))).sort((a, b) => (norm ? outOfTen(b.averageScore, b.category) - outOfTen(a.averageScore, a.category) : b.averageScore - a.averageScore) || b.voteCount - a.voteCount);
  const advanced = pick(ctx.state.rankings.advanced, true);
  return advanced.length ? advanced : pick(ctx.state.rankings.apto, false);
}
const scoreLabel = (ctx: SocialContext, entry: RankingEntry) => ctx.state.rankings.advanced.includes(entry) ? one(outOfTen(entry.averageScore, entry.category), 2) : `${Math.round(entry.averageScore)}% apto`;
const groupDetail = (g?: Group) => g ? [categoryDesign[g.category].plural.replace(/s$/, ''), g.locality].filter(Boolean).join(' · ') : '';

const designs: SocialDesign[] = [
  { id: 'orden-dia', name: 'Orden de actuación del día', description: 'Las agrupaciones de la sesión en su orden, con la hora estimada.', needs: ['session'], build: ctx => {
    const session = sessionOf(ctx); const list = performancesOf(ctx, session?.id);
    // Si todas las actuaciones comparten hora (solo se conoce el inicio de la sesión), la hora va solo en la cabecera.
    const sameTime = new Set(list.map(p => p.actTime)).size <= 1;
    const rows: DesignRow[] = list.map(p => ({ rank: String(p.index + 1), label: p.group.name, detail: groupDetail(p.group), value: sameTime ? undefined : madridTime(p.actTime), color: catColor(p.group.category) }));
    return { filename: `orden-${slug(session?.name || 'sesion')}`,
      spec: { kicker: 'Orden de actuación', title: session?.name || 'Sesión pendiente', subtitle: session ? `${session.date} · ${session.time} · ${session.location}` : '', rows, empty: rows.length ? undefined : 'El orden de actuación de esta sesión todavía no se ha publicado.', note: sameTime ? `Empieza a las ${list[0] ? madridTime(list[0].actTime) : session?.time ?? ''} · El orden puede variar según el directo` : 'Horas aproximadas. Pueden variar según el directo.' },
      caption: `🎭 Orden de actuación · ${session?.name ?? ''}\n📅 ${session?.date ?? ''} · ${session?.time ?? ''} · ${session?.location ?? ''}\n\n${list.map(p => `${p.index + 1}. ${p.group.name} (${p.group.category})`).join('\n')}\n\n${SIGN}\n\n${TAGS}` };
  } },
  { id: 'empieza-sesion', name: 'Empieza la sesión', description: 'Aviso de comienzo con fecha, hora, lugar y número de agrupaciones.', needs: ['session'], build: ctx => {
    const session = sessionOf(ctx); const list = performancesOf(ctx, session?.id); const counts = categoryOrder.map(cat => ({ cat, n: list.filter(p => p.group.category === cat).length })).filter(x => x.n);
    return { filename: `empieza-${slug(session?.name || 'sesion')}`,
      spec: { kicker: phaseNames[session?.phase || 'preliminares'] || 'COAC 2027', title: '¡Se abre el telón!', subtitle: 'Empieza la sesión. Vota en directo cada actuación.', accent: brand.fuchsia,
        hero: { name: session?.name || 'Sesión del COAC', color: brand.fuchsia, eyebrow: 'Hoy en el Falla', lines: [session ? `${session.date} · ${session.time}` : '', session?.location || 'Gran Teatro Falla', `${list.length} ${list.length === 1 ? 'agrupación' : 'agrupaciones'} en escena`].filter(Boolean), badge: 'EMPIEZA LA SESIÓN' },
        stats: counts.map(({ cat, n }) => ({ label: n === 1 ? cat : categoryDesign[cat].plural, value: String(n), color: categoryDesign[cat].color })) },
      caption: `🎺 ¡Empieza la sesión! ${session?.name ?? ''}\n📍 ${session?.location ?? 'Gran Teatro Falla'} · ${session?.time ?? ''}\n\n${list.map(p => `${p.index + 1}. ${p.group.name}`).join('\n')}\n\nAPTO, NO APTO o puntúa como jurado en ${SITE} 👉 enlace en la bio\n📲 Con @carnavalinense\n\n${TAGS}` };
  } },
  { id: 'actuando', name: 'Agrupación actuando', description: 'Destaca la agrupación que está en escena con el indicador de directo.', needs: ['performance'], build: ctx => {
    const found = performanceOf(ctx); const g = found?.performance.group;
    return { filename: `actuando-${slug(g?.name || 'agrupacion')}`,
      spec: { kicker: found?.session.name || 'En directo', title: 'Ahora en el Falla', subtitle: '¿Apto o no apto? Tu voto cuenta en votacoac.es', accent: catColor(g?.category),
        hero: g ? { name: g.name, color: catColor(g.category), eyebrow: g.category, badge: '● EN DIRECTO', lines: [g.author && `Autoría: ${g.author}`, g.locality && `Procedencia: ${g.locality}`, `Actuación ${found!.performance.index + 1} de ${found!.total}`].filter(Boolean) as string[] } : undefined,
        empty: g ? undefined : 'Elige una actuación para generar este diseño.' },
      caption: g ? `🔴 EN DIRECTO · ${g.name}\n${g.category}${g.locality ? ` de ${g.locality}` : ''}${g.author ? `\n✍️ ${g.author}` : ''}\n\n¿APTO o NO APTO? Vota ahora en ${SITE} 🗳️\n📲 Con @carnavalinense\n\n${TAGS}${tagOf(g.category)}` : '' };
  } },
  { id: 'resultado', name: 'Resultado de una agrupación', description: 'Nota del jurado popular, porcentaje de aptos y número de votos de una actuación.', needs: ['performance'], build: ctx => {
    const found = performanceOf(ctx); const g = found?.performance.group; const m = found ? metricOf(ctx, found.performance.id) : null;
    const stats = m ? [m.advanced && { label: `Nota del jurado popular (sobre 10) · ${votes(m.advanced.count)}`, value: one(outOfTen(m.advanced.average, g?.category), 2), color: brand.blue }, m.apto && { label: `Aptos · ${votes(m.apto.count)}`, value: `${Math.round(m.apto.average)}%`, color: brand.green }, m.apto && { label: 'No aptos', value: `${100 - Math.round(m.apto.average)}%`, color: brand.fuchsia }].filter(Boolean) as DesignSpec['stats'] : [];
    const enough = !!m && m.total >= minVotes(ctx);
    return { filename: `resultado-${slug(g?.name || 'agrupacion')}`,
      spec: { kicker: 'Resultado popular', title: 'Así ha votado el público', subtitle: found?.session.name, accent: catColor(g?.category), note: POPULAR_NOTE,
        hero: g ? { name: g.name, color: catColor(g.category), eyebrow: g.category, lines: [g.locality ? `Procedencia: ${g.locality}` : '', `${votes(m?.total ?? 0)} en total`].filter(Boolean) } : undefined,
        stats: enough ? stats : undefined, empty: !g ? 'Elige una actuación para generar este diseño.' : undefined, rows: g && !enough ? [{ label: 'Todavía no hay votos suficientes', detail: `Se necesitan al menos ${minVotes(ctx)} votos para publicar un resultado.` }] : undefined },
      caption: g && m ? `📊 Resultado popular · ${g.name}\n${m.advanced ? `⭐ Jurado popular: ${one(outOfTen(m.advanced.average, g.category), 2)} sobre 10 (${votes(m.advanced.count)})\n` : ''}${m.apto ? `✅ ${Math.round(m.apto.average)}% apto · ❌ ${100 - Math.round(m.apto.average)}% no apto (${votes(m.apto.count)})\n` : ''}\n${POPULAR_NOTE}.\n\n${SIGN}\n\n${TAGS}${tagOf(g.category)}` : '' };
  } },
  { id: 'favorita-noche', name: 'Favorita de la noche', description: 'La actuación mejor valorada de la sesión con votos suficientes.', needs: ['session'], build: ctx => {
    const session = sessionOf(ctx); const ranked = sessionRanking(ctx, session?.id); const best = ranked[0];
    return { filename: `favorita-${slug(session?.name || 'sesion')}`,
      spec: { kicker: 'Favorita de la noche', title: 'El público ha hablado', subtitle: session?.name, accent: brand.yellow, note: POPULAR_NOTE,
        hero: best ? { name: best.group.name, color: catColor(best.group.category), eyebrow: best.group.category, badge: '★ FAVORITA DEL PÚBLICO', lines: [best.label, votes(best.count)] } : undefined,
        empty: best ? undefined : `Aún no hay ninguna actuación de esta sesión con ${minVotes(ctx)} votos o más.` },
      caption: best ? `⭐ La favorita de la noche: ${best.group.name}\n${best.label} · ${votes(best.count)}\n${session?.name ?? ''}\n\n${POPULAR_NOTE}.\n\n${SIGN}\n\n${TAGS}${tagOf(best.group.category)}` : '' };
  } },
  { id: 'clasificacion-sesion', name: 'Clasificación de la sesión', description: 'Las actuaciones de la sesión ordenadas por la valoración del público.', needs: ['session'], build: ctx => {
    const session = sessionOf(ctx); const ranked = sessionRanking(ctx, session?.id);
    return { filename: `clasificacion-${slug(session?.name || 'sesion')}`,
      spec: { kicker: 'Clasificación de la sesión', title: session?.name || 'Sesión', subtitle: `Nota del jurado popular sobre 10 · mínimo ${minVotes(ctx)} votos`, note: POPULAR_NOTE,
        rows: ranked.map((r, i) => ({ rank: String(i + 1), label: r.group.name, detail: `${r.group.category} · ${votes(r.count)}`, value: r.short, color: catColor(r.group.category), bar: r.ratio })), empty: ranked.length ? undefined : 'Todavía no hay votos suficientes en esta sesión.' },
      caption: `📊 Clasificación popular · ${session?.name ?? ''}\n\n${ranked.map((r, i) => `${i + 1}. ${r.group.name} · ${r.short} (${votes(r.count)})`).join('\n')}\n\n${POPULAR_NOTE}.\n\n${SIGN}\n\n${TAGS}` };
  } },
  { id: 'clasificacion-modalidades', name: 'Clasificación general por modalidades', description: 'Las cinco primeras de cada modalidad (o diez de una sola).', needs: ['category'], build: ctx => {
    const cats = ctx.category === 'Todas' ? categoryOrder : [ctx.category]; const size = cats.length === 1 ? 10 : 5;
    const blocks: DesignBlock[] = cats.map(cat => ({ title: categoryDesign[cat].plural, color: categoryDesign[cat].color, rows: popularRanking(ctx, cat).slice(0, size).map((r, i) => ({ rank: String(i + 1), label: r.groupName, detail: votes(r.voteCount), value: scoreLabel(ctx, r) })) }));
    const single = cats.length === 1;
    return { filename: `clasificacion-${single ? slug(cats[0]) : 'modalidades'}`,
      spec: { kicker: 'Clasificación general', title: single ? `${categoryDesign[cats[0]].plural} del público` : 'Así va el COAC popular', subtitle: `Nota del jurado popular sobre 10 · mínimo ${minVotes(ctx)} votos`, note: POPULAR_NOTE, accent: single ? catColor(cats[0]) : brand.yellow,
        ...(single ? { rows: blocks[0].rows.map(r => ({ ...r, color: blocks[0].color })), empty: blocks[0].rows.length ? undefined : 'Todavía no hay votos suficientes en esta modalidad.' } : { blocks }) },
      caption: `🏆 Clasificación general del público\n\n${blocks.map(b => `${b.title}:\n${b.rows.map(r => `${r.rank}. ${r.label} · ${r.value}`).join('\n') || 'Pendiente de votos'}`).join('\n\n')}\n\n${POPULAR_NOTE}.\n\n${SIGN}\n\n${TAGS}` };
  } },
  { id: 'mejores-repertorios', name: 'Mejores repertorios', description: 'Mejores presentaciones, pasodobles, cuplés, estribillos y popurrís según el modo jurado.', needs: ['category'], build: ctx => {
    const sections = repertoireSections(ctx);
    const blocks: DesignBlock[] = sections.slice(0, 6).map((s, i) => ({ title: s.label, color: [brand.blue, brand.fuchsia, brand.green, brand.orange, brand.yellow, brand.navy][i % 6], rows: s.top.slice(0, 3).map((r, j) => ({ rank: String(j + 1), label: r.group.name, detail: `${r.group.category} · ${votes(r.count)}`, value: one(r.average, 2) })) }));
    return { filename: `mejores-repertorios${ctx.category === 'Todas' ? '' : '-' + slug(ctx.category)}`,
      spec: { kicker: 'Mejores repertorios', title: ctx.category === 'Todas' ? 'Lo mejor de cada apartado' : `Lo mejor en ${categoryDesign[ctx.category].plural.toLowerCase()}`, subtitle: 'Media de las puntuaciones como jurado (sobre 10)', note: POPULAR_NOTE, blocks, empty: blocks.length ? undefined : 'Todavía no hay puntuaciones de jurado suficientes.' },
      caption: `🎼 Mejores repertorios según el jurado popular\n\n${blocks.map(b => `${b.title}: ${b.rows.map(r => `${r.label} (${r.value})`).join(', ')}`).join('\n')}\n\n${POPULAR_NOTE}.\n\n${SIGN}\n\n${TAGS}` };
  } },
  { id: 'pases-publico', name: 'Pases de fase del público', description: 'Quién pasaría de fase si decidiera el público, con los cupos configurados.', needs: ['phase', 'category'], build: ctx => {
    const target = nextPhase[ctx.phase] || 'semifinales'; const limits = ctx.state.competition?.config.forecasts[(target === 'cuartos' ? 'semifinales' : target) as 'semifinales' | 'final']?.limits;
    const cats = ctx.category === 'Todas' ? categoryOrder : [ctx.category];
    const blocks: DesignBlock[] = cats.map(cat => { const quota = limits?.[cat] ?? (cat === 'Cuarteto' ? 3 : 4); return { title: `${categoryDesign[cat].plural} · ${quota} pases`, color: categoryDesign[cat].color, rows: popularRanking(ctx, cat).slice(0, Math.min(quota, cats.length === 1 ? 12 : 5)).map((r, i) => ({ rank: String(i + 1), label: r.groupName, value: scoreLabel(ctx, r) })) }; });
    return { filename: `pases-publico-${slug(phaseNames[target] || target)}`,
      spec: { kicker: `Rumbo a ${phaseNames[target] || target}`, title: 'Si decidiera el público…', subtitle: 'Pasarían de fase estas agrupaciones', note: POPULAR_NOTE, blocks: cats.length === 1 ? undefined : blocks, rows: cats.length === 1 ? blocks[0].rows.map(r => ({ ...r, color: blocks[0].color })) : undefined, empty: blocks.some(b => b.rows.length) ? undefined : 'Todavía no hay votos suficientes para calcular los pases.' },
      caption: `🎟️ Los pases a ${phaseNames[target] || target} según el público\n\n${blocks.map(b => `${b.title}:\n${b.rows.map(r => `${r.rank}. ${r.label}`).join('\n') || 'Pendiente'}`).join('\n\n')}\n\n${POPULAR_NOTE}. ¿Acertará el jurado?\n\n${SIGN}\n\n${TAGS}` };
  } },
  { id: 'publico-jurado', name: 'Público frente al jurado oficial', description: 'Compara la clasificación popular con el fallo oficial publicado.', needs: ['phase', 'category'], build: ctx => {
    const cats = ctx.category === 'Todas' ? categoryOrder : [ctx.category];
    const official = ctx.official.filter(r => r.phase === ctx.phase && cats.includes(r.category));
    const blocks: DesignBlock[] = cats.map(cat => { const ranking = popularRanking(ctx, cat); const list = official.filter(r => r.category === cat).sort((a, b) => (a.position ?? 999) - (b.position ?? 999)).slice(0, cats.length === 1 ? 10 : 4);
      return { title: categoryDesign[cat].plural, color: categoryDesign[cat].color, rows: list.map(r => { const g = ctx.state.catalog.groups.find(x => x.id === r.groupId); const pos = ranking.findIndex(x => x.groupId === r.groupId); return { rank: r.position ? String(r.position) : '✓', label: g?.name || r.groupId, value: pos >= 0 ? `Público ${pos + 1}º` : 'Público —' }; }) }; });
    return { filename: `publico-vs-jurado-${slug(phaseNames[ctx.phase] || ctx.phase)}`,
      spec: { kicker: 'Público vs. jurado', title: `¿Coincide el jurado? · ${phaseNames[ctx.phase] || ctx.phase}`, subtitle: 'Número: puesto oficial · Derecha: puesto del público', note: 'Fallo oficial del jurado del COAC frente al veredicto popular de VotaCOAC', blocks: cats.length > 1 ? blocks : undefined, rows: cats.length === 1 ? blocks[0].rows.map(r => ({ ...r, color: blocks[0].color })) : undefined, empty: official.length ? undefined : 'El fallo oficial de esta fase todavía no se ha publicado en VotaCOAC.' },
      caption: official.length ? `⚖️ Público vs. jurado oficial · ${phaseNames[ctx.phase] || ctx.phase}\n\n${blocks.map(b => `${b.title}:\n${b.rows.map(r => `${r.rank}. ${r.label} (${r.value})`).join('\n')}`).join('\n\n')}\n\nFallo oficial del jurado frente al veredicto popular de VotaCOAC.\n\n${SIGN}\n\n${TAGS}` : '' };
  } },
  { id: 'ganadores-popular', name: 'Ganadores del COAC popular', description: 'La primera de cada modalidad según el público.', needs: [], build: ctx => {
    const winners = categoryOrder.map(cat => ({ cat, entry: popularRanking(ctx, cat)[0] }));
    return { filename: 'ganadores-coac-popular',
      spec: { kicker: 'COAC popular 2027', title: 'Los primeros premios del público', subtitle: 'La afición ha votado en votacoac.es', accent: brand.yellow, note: POPULAR_NOTE,
        rows: winners.map(({ cat, entry }) => ({ rank: '1º', label: entry?.groupName || 'Pendiente de votos', detail: entry ? `${cat} · ${votes(entry.voteCount)}` : cat, value: entry ? scoreLabel(ctx, entry) : '', color: categoryDesign[cat].color })) },
      caption: `🏆 Ganadores del COAC popular 2027\n\n${winners.map(({ cat, entry }) => `${categoryDesign[cat].plural}: ${entry?.groupName ?? 'pendiente'}${entry ? ` (${scoreLabel(ctx, entry)}, ${votes(entry.voteCount)})` : ''}`).join('\n')}\n\n${POPULAR_NOTE}.\n\nGracias por votar 💙\n${SIGN}\n\n${TAGS}` };
  } },
  { id: 'estadisticas-noche', name: 'Estadísticas y curiosidades', description: 'Votos de la noche, la más votada, la más apta y otros datos de la sesión.', needs: ['session'], build: ctx => {
    const session = sessionOf(ctx); const list = performancesOf(ctx, session?.id).map(p => ({ p, m: metricOf(ctx, p.id) }));
    const total = list.reduce((s, x) => s + x.m.total, 0); const most = [...list].sort((a, b) => b.m.total - a.m.total)[0];
    const apt = list.filter(x => (x.m.apto?.count ?? 0) >= minVotes(ctx)).sort((a, b) => b.m.apto!.average - a.m.apto!.average)[0];
    const jury = list.reduce((s, x) => s + (x.m.advanced?.count ?? 0), 0);
    const stats = [{ label: 'Votos en la sesión', value: total.toLocaleString('es-ES'), color: brand.blue }, { label: 'Puntuaciones como jurado', value: jury.toLocaleString('es-ES'), color: brand.fuchsia }, { label: 'Agrupaciones en escena', value: String(list.length), color: brand.green }, { label: 'Votos por actuación', value: list.length ? one(total / list.length, 0) : '0', color: brand.orange }];
    const rows: DesignRow[] = [most && most.m.total ? { label: `La más votada: ${most.p.group.name}`, detail: votes(most.m.total), color: brand.blue } : null, apt ? { label: `La más apta: ${apt.p.group.name}`, detail: `${Math.round(apt.m.apto!.average)}% de aptos`, color: brand.green } : null].filter(Boolean) as DesignRow[];
    return { filename: `estadisticas-${slug(session?.name || 'sesion')}`,
      spec: { kicker: 'La noche en datos', title: 'Curiosidades de la sesión', subtitle: session?.name, stats, rows: rows.length ? rows : undefined, note: 'Datos de participación de VotaCOAC' },
      caption: `🔢 La noche en datos · ${session?.name ?? ''}\n🗳️ ${total.toLocaleString('es-ES')} votos · ⭐ ${jury.toLocaleString('es-ES')} puntuaciones como jurado\n${most && most.m.total ? `🔥 La más votada: ${most.p.group.name}\n` : ''}${apt ? `✅ La más apta: ${apt.p.group.name} (${Math.round(apt.m.apto!.average)}%)\n` : ''}\n${SIGN}\n\n${TAGS}` };
  } },
];
export const socialDesigns = designs;

function sessionRanking(ctx: SocialContext, sessionId?: string) {
  const floor = minVotes(ctx); const list = sessionId ? performancesOf(ctx, sessionId) : [];
  const scored = list.map(p => { const m = metricOf(ctx, p.id); if (m.advanced && m.advanced.count >= floor) { const v = outOfTen(m.advanced.average, p.group.category); return { group: p.group, value: v, count: m.advanced.count, short: one(v, 2), label: `Jurado popular: ${one(v, 2)} sobre 10`, kind: 0 }; }
    if (m.apto && m.apto.count >= floor) return { group: p.group, value: m.apto.average, count: m.apto.count, short: `${Math.round(m.apto.average)}%`, label: `${Math.round(m.apto.average)}% de aptos`, kind: 1 }; return null; }).filter(Boolean) as { group: Group; value: number; count: number; short: string; label: string; kind: number }[];
  scored.sort((a, b) => a.kind - b.kind || b.value - a.value || b.count - a.count); const top = Math.max(...scored.map(s => s.value), 1);
  return scored.map(s => ({ ...s, ratio: s.value / top }));
}

export const sectionLabels: Record<string, string> = { presentation: 'Presentaciones', presentacion: 'Presentaciones', pasodobles: 'Pasodobles', tangos: 'Tangos', cuples: 'Cuplés', estribillos: 'Estribillos', popurri: 'Popurrís', parodia: 'Parodias', parodias: 'Parodias', temaLibre: 'Temas libres', temas: 'Temas libres', tipo: 'Tipo', impresionGeneral: 'Impresión general' };
/** Agrupa los apartados numerados (pasodobles1, pasodobles2…) y devuelve las mejores agrupaciones por apartado. */
function repertoireSections(ctx: SocialContext) {
  const filtered = ctx.repertoire.filter(r => { const g = ctx.state.catalog.groups.find(x => x.id === r.groupId); return g && (ctx.category === 'Todas' || g.category === ctx.category); });
  const bySection = new Map<string, Map<string, { sum: number; count: number }>>();
  for (const r of filtered) { const key = r.section.replace(/\d+$/, ''); if (!sectionLabels[key] || key === 'tipo' || key === 'impresionGeneral') continue; const groups = bySection.get(key) ?? new Map(); const prev = groups.get(r.groupId) ?? { sum: 0, count: 0 }; groups.set(r.groupId, { sum: prev.sum + r.average * r.count, count: Math.max(prev.count, r.count) }); bySection.set(key, groups); }
  const floor = minVotes(ctx);
  return [...bySection.entries()].map(([key, groups]) => ({ key, label: sectionLabels[key], top: [...groups.entries()].map(([groupId, v]) => { const parts = filtered.filter(r => r.groupId === groupId && r.section.replace(/\d+$/, '') === key); const weight = parts.reduce((s, p) => s + p.count, 0); return { group: ctx.state.catalog.groups.find(g => g.id === groupId)!, average: weight ? v.sum / weight : 0, count: v.count }; }).filter(x => x.count >= floor).sort((a, b) => b.average - a.average || b.count - a.count) })).filter(s => s.top.length);
}

export type PersonalStoryKind = 'votes' | 'prediction' | 'league' | 'wrapped';
/** Diseños para que cada persona comparta lo suyo en Stories. Solo usa sus propios datos. */
export function personalStory(state: AppState, kind: PersonalStoryKind, selection?: Record<GroupCategory, string[]>): { spec: DesignSpec; caption: string; filename: string } {
  const handle = state.competition?.personal.handle; const who = handle ? `@${handle}` : state.user?.name?.split(' ')[0] || 'Mi Carnaval';
  if (kind === 'votes') {
    const votesList = state.personal.votes.filter(v => v.votingType !== 'Aguja de Oro');
    const byGroup = new Map<string, DesignRow>();
    for (const v of votesList) { const key = v.groupId || v.groupName; const prev = byGroup.get(key); const value = v.votingType === 'Avanzado' ? one(outOfTen(v.score ?? 0, v.category), 1) : v.apto ? 'APTO' : 'NO APTO';
      byGroup.set(key, { label: v.groupName, detail: prev ? `${prev.detail} · ${v.votingType}` : `${v.category} · ${v.votingType}`, value: v.votingType === 'Avanzado' || !prev ? value : prev.value, color: v.votingType === 'Apto/No Apto' && !v.apto ? brand.fuchsia : catColor(v.category) }); }
    const rows = [...byGroup.values()].slice(0, 9);
    return { filename: 'mis-votos-votacoac', caption: `Así he votado el COAC 2027 en ${SITE} 🎭 ¿Y tú?`,
      spec: { kicker: 'Mis votos', title: `El jurado soy yo`, subtitle: `${who} · ${state.personal.votes.length} votos en el COAC 2027`, rows, empty: rows.length ? undefined : 'Todavía no he votado ninguna actuación.', note: 'Vota tú también en votacoac.es', accent: brand.fuchsia } };
  }
  if (kind === 'wrapped') {
    const w = buildWrapped(state.personal.votes, outOfTen);
    const rows: DesignRow[] = w.top.map((p, i) => ({ rank: String(i + 1), label: p.name, detail: `${p.category} · mi nota`, value: one(p.value, 1), color: catColor(p.category) }));
    if (w.needle) rows.push({ label: w.needle.name, detail: 'Mi Aguja de Oro', value: `${w.needle.value}/10`, color: brand.orange });
    return { filename: 'mi-carnaval-wrapped-votacoac', caption: `Mi Carnaval Wrapped del COAC 2027: ${w.persona.title} 🎭 Descubre el tuyo en ${SITE}`,
      spec: { kicker: 'Carnaval Wrapped 2027', title: w.persona.title, subtitle: `${who} · ${w.persona.text}`, accent: brand.yellow,
        stats: [{ label: 'Votos emitidos', value: n0(w.total), color: brand.blue }, { label: 'Agrupaciones', value: n0(w.groups), color: brand.fuchsia }, { label: w.aptoRate === null ? 'Notas de jurado' : 'Aptos', value: w.aptoRate === null ? n0(w.jury) : `${w.aptoRate}%`, color: brand.green }, { label: 'Modalidad favorita', value: w.favoriteCategory ? categoryDesign[w.favoriteCategory.category].plural : '—', color: brand.yellow }],
        rows, empty: w.total ? undefined : 'Mi Wrapped se llenará con mis votos del concurso.', note: 'Resumen con mis votos en VotaCOAC · No es el fallo oficial' } };
  }
  if (kind === 'prediction') {
    const pick = selection ?? state.personal.prediction;
    const blocks: DesignBlock[] = categoryOrder.map(cat => ({ title: categoryDesign[cat].plural, color: categoryDesign[cat].color, rows: (pick[cat] ?? []).slice(0, 5).map((id, i) => ({ rank: String(i + 1), label: state.catalog.groups.find(g => g.id === id)?.name || 'Por elegir' })) }));
    return { filename: 'mi-quiniela-votacoac', caption: `Mis cinco de cada modalidad para el COAC 2027 🔮 Haz la tuya en ${SITE}`,
      spec: { kicker: 'Mi quiniela', title: 'Mis cinco por modalidad', subtitle: `${who} apuesta por estas agrupaciones`, blocks, note: 'Pronóstico personal · Sin relación con el jurado oficial', accent: brand.green } };
  }
  const p = state.competition?.personal;
  return { filename: 'mi-clasificacion-votacoac', caption: `Voy ${p?.position ? `${p.position}º` : 'en la pelea'} en la liga de pronósticos de VotaCOAC 🏆 Juega en ${SITE}`,
    spec: { kicker: 'Mi clasificación', title: p?.position ? `Voy ${p.position}º en la liga` : 'Mi temporada de Carnaval', subtitle: who, accent: brand.yellow,
      stats: [{ label: 'Puntos', value: n0(p?.points ?? 0), color: brand.yellow }, { label: 'Aciertos', value: n0(p?.hits ?? 0), color: brand.green }, { label: 'Puestos exactos', value: n0(p?.exactHits ?? 0), color: brand.fuchsia }, { label: 'Votos emitidos', value: n0(state.personal.votes.length), color: brand.blue }],
      rows: (p?.badges ?? []).slice(0, 3).map(b => ({ label: b.name, detail: 'Insignia conseguida', color: brand.orange })), note: 'Liga de pronósticos de VotaCOAC' } };
}
const n0 = (v: number) => v.toLocaleString('es-ES');

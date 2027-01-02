'use client';
import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { useApp } from './app-provider';
import { Podium, ResourceMessage } from './competition-ui';
import { useCompetitionResource } from '@/hooks/use-competition';
import { categoryOrder, categoryDesign } from '@/lib/design';
import { phaseLabels, type PopularEntry, type PopularRanking, type RankingType } from '@/lib/competition';
import type { ActiveView, GroupCategory } from '@/lib/types';
import './rankings-view.css';

const fmt = (n: number | null | undefined, digits = 1) => n == null ? '—' : n.toLocaleString('es', { maximumFractionDigits: digits });
const votesLabel = (n: number) => `${n.toLocaleString('es')} ${n === 1 ? 'voto' : 'votos'}`;
const modes: { id: RankingType; label: string }[] = [{ id: 'advanced', label: 'Por puntuación' }, { id: 'apto', label: 'Apto / No apto' }, { id: 'aguja', label: 'Aguja de Oro' }];
const phases = ['preliminares', 'cuartos', 'semifinales', 'final'];

/** Clasificaciones populares de VotaCOAC. Los datos y el criterio estadístico vienen del servidor. */
export function RankingsPanel({ onNavigate }: { onNavigate: (view: ActiveView) => void }) {
  const { state } = useApp();
  const [mode, setMode] = useState<RankingType>('advanced'); const [category, setCategory] = useState<GroupCategory>('Comparsa'); const [scope, setScope] = useState('');
  const [kind, value] = scope.split(':');
  const path = `/api/competition/rankings?type=${mode}&category=${category}${kind === 'phase' ? `&phase=${value}` : kind === 'session' ? `&session=${encodeURIComponent(value)}` : ''}`;
  const resource = useCompetitionResource<PopularRanking>(path); const data = resource.data;
  const availablePhases = useMemo(() => phases.filter(p => state.catalog.sessions.some(s => (s.phase || 'preliminares') === p)), [state.catalog.sessions]);
  const unit = mode === 'apto' ? '%' : `/${data?.max ?? ''}`;
  const rows = data?.entries ?? []; const withPodium = rows.length >= 2; const listRows = withPodium ? rows.slice(3) : rows;
  const detail = (e: PopularEntry) => mode === 'apto' ? `${fmt(e.aptoPct)} % aptos · ${votesLabel(e.votes)}` : `media ${fmt(e.average)} · ${votesLabel(e.votes)}`;

  return <>
    <div className="page-intro intro-yellow"><div><span className="mini-label">El veredicto de la afición</span><h1>Así suena la comunidad.</h1><p>Clasificación popular de VotaCOAC con los votos registrados. <strong>No es el fallo oficial del jurado del COAC.</strong></p></div></div>
    <div className="ranking-controls filter-bar">
      <div className="mode-switch" aria-label="Tipo de clasificación">{modes.map(item => <motion.button whileTap={{ scale: 0.95 }} key={item.id} aria-pressed={mode === item.id} className={mode === item.id ? 'is-active' : ''} onClick={() => setMode(item.id)}>{item.label}</motion.button>)}</div>
      <div className="category-filters" aria-label="Modalidad">{categoryOrder.map(cat => <button className={`category-filter ${category === cat ? 'selected' : ''}`} data-category={cat} key={cat} aria-pressed={category === cat} onClick={() => setCategory(cat)}>{categoryDesign[cat].plural}</button>)}</div>
      {mode !== 'aguja' && (availablePhases.length > 0 || state.catalog.sessions.length > 0) && <label className="ranking-scope">Ver<select value={scope} onChange={e => setScope(e.target.value)}><option value="">Todo el concurso</option>{availablePhases.length > 0 && <optgroup label="Por fase">{availablePhases.map(p => <option key={p} value={`phase:${p}`}>{phaseLabels[p]}</option>)}</optgroup>}{state.catalog.sessions.length > 0 && <optgroup label="Por sesión">{state.catalog.sessions.map(s => <option key={s.id} value={`session:${s.id}`}>{s.name}{s.date ? ` · ${s.date}` : ''}</option>)}</optgroup>}</select></label>}
    </div>
    <ResourceMessage error={resource.error} loading={false} reload={resource.reload} />
    <div className="ranking-layout"><section className="ranking-panel" aria-busy={resource.loading}>
      <div className="panel-heading"><h2>{categoryDesign[category].plural}</h2><span>{mode === 'apto' ? '% de aptos ajustado' : data?.method.method === 'bayes' ? 'Puntuación ajustada' : 'Media de puntos'}</span></div>
      <AnimatePresence mode="wait" initial={false}>{rows.length ? <motion.div key={path} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.15 } }}>
        {withPodium && <Podium label={`Podio de ${categoryDesign[category].plural}`} entries={rows.slice(0, 3).map(r => ({ key: r.groupId, position: r.position ?? 0, name: r.groupName, value: fmt(r.adjusted), unit, detail: detail(r) }))} />}
        {listRows.length > 0 && <ol className="ranking-list" start={(withPodium ? 3 : 0) + 1}>{listRows.map(entry => <RankingRow key={entry.groupId} entry={entry} mode={mode} max={data?.max ?? 100} color={categoryDesign[category].color} detail={detail(entry)} unit={unit} />)}</ol>}
      </motion.div> : <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="empty-state"><span className="empty-number" aria-hidden="true">{resource.loading ? '…' : '—'}</span><h3>{resource.loading ? 'Cargando resultados' : 'Aquí empieza el ranking'}</h3><p>{data?.insufficient.length ? `Ninguna agrupación alcanza todavía los ${data.method.minVotes} votos necesarios para clasificar.` : 'Todavía no hay votos de este tipo con este filtro. El primero puede ser el tuyo.'}</p><button className="action-button action-blue" onClick={() => onNavigate(mode === 'aguja' ? 'aguja' : 'funciones')}>Ir a votar <ArrowRight size={16} /></button></motion.div>}</AnimatePresence>
      {!!data?.insufficient.length && <details className="ranking-pending"><summary>{data.insufficient.length} {data.insufficient.length === 1 ? 'agrupación' : 'agrupaciones'} sin votos suficientes (mínimo {data.method.minVotes})</summary><ul>{data.insufficient.map(e => <li key={e.groupId}><span>{e.groupName}</span><small>{votesLabel(e.votes)}</small></li>)}</ul></details>}
    </section>
    <aside className="ranking-explainer"><span className="mini-label">Los datos, claros</span><h2>Tu voto cuenta.</h2>
      <div className="community-metric"><strong>{data ? data.votes.toLocaleString('es') : '—'}</strong><span>votos en esta clasificación</span></div>
      <div className="community-metric"><strong>{state.counts.participants.toLocaleString('es')}</strong><span>personas han votado en la edición</span></div>
      <p>{data?.method.description ?? 'Un voto por persona, actuación y tipo.'}</p>
      {data?.method.method === 'bayes' && data.method.prior != null && <p>Media de la modalidad con este filtro: {fmt(data.method.prior)}{unit}.</p>}
      <p>Se actualiza al votar y cada 30 segundos.</p>
    </aside></div>
    {data?.comparison && <OfficialComparison data={data} />}
    {mode === 'advanced' && data?.sections.some(s => s.entries.length) && <section className="ranking-sections"><div className="panel-heading"><h2>Lo mejor del repertorio</h2><span>Media de 0 a 10 por apartado</span></div><div className="ranking-section-grid">{data.sections.filter(s => s.entries.length).map(section => <article key={section.key} className="ranking-section-card"><h3>{section.label}</h3><ol>{section.entries.slice(0, 5).map(e => <li key={e.groupId}><span className={`ranking-position position-${e.position}`}>{e.position}</span><span className="section-name">{e.groupName}</span><strong>{fmt(e.adjusted, 2)}</strong><small>{votesLabel(e.votes)}</small></li>)}</ol></article>)}</div></section>}
    {data?.personal && data.personal.length > 0 && <PersonalComparison data={data} unit={unit} />}
    {data && !data.personal && state.user === null && rows.length > 0 && <p className="small-note mt-6">Inicia sesión y vota para ver tu propia clasificación comparada con la del público.</p>}
  </>;
}

function RankingRow({ entry, mode, max, color, detail, unit }: { entry: PopularEntry; mode: RankingType; max: number; color: string; detail: string; unit: string }) {
  const pct = Math.max(0, Math.min(100, (entry.adjusted ?? 0) / max * 100)); const official = entry.official?.at(-1);
  return <motion.li initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }} className="ranking-row">
    <span className={`ranking-position position-${entry.position}`}>{entry.position}</span>
    <div className="ranking-group"><h3>{entry.groupName}</h3><span>{detail}{official ? ` · Oficial: ${phaseLabels[official.phase] ?? official.phase}${official.position ? ` (${official.position}º)` : ''}` : ''}</span>
      {mode === 'apto' ? <div className="apto-split" role="img" aria-label={`${fmt(entry.aptoPct)} % aptos y ${fmt(entry.noAptoPct)} % no aptos`}><span className="is-apto" style={{ width: `${entry.aptoPct ?? 0}%` }} /><span className="is-no-apto" style={{ width: `${entry.noAptoPct ?? 0}%` }} /></div>
        : <div className="ranking-progress" role="img" aria-label={`${fmt(entry.adjusted)} de ${max}`}><motion.span style={{ width: `${pct}%`, background: color }} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} /></div>}
    </div>
    <strong className="ranking-score">{fmt(entry.adjusted)}<small>{unit}</small></strong>
  </motion.li>;
}

function OfficialComparison({ data }: { data: PopularRanking }) {
  const c = data.comparison!; const label = c.phase === 'final' ? 'la Gran Final' : phaseLabels[c.phase]?.toLowerCase() ?? c.phase;
  return <section className="ranking-official"><div className="panel-heading"><h2>Público frente al jurado oficial</h2><span>Fallo oficial · {phaseLabels[c.phase] ?? c.phase}</span></div>
    <p className="ranking-official-summary"><strong>{c.matches} de {c.size}</strong> {c.phase === 'final' && data.phase === 'final' ? 'puestos de la final coinciden con el top del público.' : `clasificadas para ${label} también están en el top ${c.size} del público.`}</p>
    <div className="table-scroll"><table><thead><tr><th>Agrupación</th><th>Jurado oficial</th><th>VotaCOAC</th></tr></thead><tbody>{c.results.map(r => <tr key={r.groupId}><td>{r.groupName}</td><td>{r.position ? `${r.position}º` : 'Clasificada'}</td><td>{r.popularPosition ? `${r.popularPosition}º` : 'Sin clasificar'}</td></tr>)}</tbody></table></div>
    {c.source && <p className="small-note">Fuente del fallo: {/^https:\/\//.test(c.source) ? <a className="text-link" href={c.source} target="_blank" rel="noreferrer">{c.source}</a> : c.source}</p>}
  </section>;
}

function PersonalComparison({ data, unit }: { data: PopularRanking; unit: string }) {
  return <section className="ranking-personal"><div className="panel-heading"><h2>Tu clasificación</h2><span>Tus votos frente a la media del público</span></div>
    <div className="table-scroll"><table><thead><tr><th>#</th><th>Agrupación</th><th>Tú</th><th>Público</th><th>Diferencia</th></tr></thead><tbody>{data.personal!.map(p => <tr key={p.groupId}><td>{p.myPosition}</td><td>{p.groupName}<small className="block">{p.publicPosition ? `${p.publicPosition}º del público` : 'Sin clasificar en el público'} · {votesLabel(p.votes)}</small></td><td>{fmt(p.mine)}{unit}</td><td>{fmt(p.publicAverage)}{unit}</td><td className={p.difference == null ? '' : p.difference >= 0 ? 'diff-up' : 'diff-down'}>{p.difference == null ? '—' : `${p.difference > 0 ? '+' : ''}${fmt(p.difference)}`}</td></tr>)}</tbody></table></div>
  </section>;
}

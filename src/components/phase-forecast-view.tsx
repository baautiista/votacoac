'use client';
import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Search } from 'lucide-react';
import { useApp } from './app-provider';
import { useCompetitionResource } from '@/hooks/use-competition';
import { ResourceMessage, formatDate } from './competition-ui';
import { categoryDesign, categoryOrder, normalizeText } from '@/lib/design';
import { emptyPrediction, phaseLabels, type ForecastPhase, type OfficialResult } from '@/lib/competition';
import type { Prediction } from '@/lib/api';
import type { GroupCategory } from '@/lib/types';
import './phase-forecast-view.css';

const phases: Exclude<ForecastPhase, 'top5'>[] = ['cuartos', 'semifinales', 'final', 'ganador'];
const titles: Record<string, { title: string; text: string }> = {
  cuartos: { title: 'Pases a cuartos', text: '¿Qué agrupaciones pasarán de preliminares a cuartos de final? Los cuartetos no disputan cuartos.' },
  semifinales: { title: 'Semifinalistas', text: '¿Quiénes estarán en las semifinales?' },
  final: { title: 'Finalistas', text: 'Elige las finalistas en el orden en que crees que quedarán. Acertar el puesto exacto suma más.' },
  ganador: { title: 'Primer premio', text: 'Una agrupación por modalidad: la que crees que ganará el primer premio.' },
};
const draftKey = (phase: string) => `votacoac-2027-forecast-${phase}`;

/** Pronósticos por fase: pases de fase, finalistas y primeros premios. El servidor valida plazos, límites y aciertos. */
export function PhaseForecasts() {
  const { state, mutate, openAuth, refresh } = useApp(); const competition = state.competition;
  const official = useCompetitionResource<{ results: OfficialResult[] }>('/api/competition/official');
  const visible = phases.filter(p => competition?.config.forecasts[p]?.enabled !== false);
  const cats = (p: string) => categoryOrder.filter(cat => (competition?.config.forecasts[p as ForecastPhase]?.limits[cat] ?? 0) > 0);
  const [phase, setPhase] = useState<typeof phases[number]>(visible[0] ?? 'cuartos'); const [category, setCategory] = useState<GroupCategory>('Comparsa');
  const [selection, setSelection] = useState<Prediction>(emptyPrediction); const [dirty, setDirty] = useState(false); const [busy, setBusy] = useState(false); const [message, setMessage] = useState(''); const [search, setSearch] = useState('');
  const saved = competition?.personal.forecasts[phase]; const window = competition?.windows[phase]; const limits = competition?.config.forecasts[phase]?.limits;
  useEffect(() => {
    setDirty(false); setMessage('');
    if (saved) { setSelection({ ...emptyPrediction(), ...saved.selection }); return; }
    try { const stored = JSON.parse(localStorage.getItem(draftKey(phase)) || 'null'); const next = emptyPrediction(); for (const cat of categoryOrder) next[cat] = Array.isArray(stored?.[cat]) ? stored[cat].filter((id: string) => state.catalog.groups.some(g => g.id === id && g.category === cat)) : []; setSelection(next); } catch { setSelection(emptyPrediction()); }
  }, [phase, saved?.updatedAt, state.user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (dirty) { try { localStorage.setItem(draftKey(phase), JSON.stringify(selection)); } catch { /* Sin almacenamiento local: el borrador sigue en pantalla. */ } } }, [selection, dirty, phase]);
  if (!competition || competition.config.modules.predictions === false || !visible.length || !limits) return null;

  const open = !!window?.open; const limit = limits[category]; const picks = selection[category];
  const resultPhase = phase === 'ganador' ? 'final' : phase;
  const results = (official.data?.results ?? []).filter(r => r.phase === resultPhase);
  const published = competition.publications.some(p => p.phase === phase);
  const isHit = (cat: GroupCategory, id: string, index: number) => { const r = results.find(x => x.category === cat && x.groupId === id); if (!r) return false; return phase === 'ganador' ? r.position === 1 : true; };
  const exact = (cat: GroupCategory, id: string, index: number) => phase === 'final' && results.find(x => x.category === cat && x.groupId === id)?.position === index + 1;
  const total = categoryOrder.reduce((sum, cat) => sum + selection[cat].length, 0);
  const hits = published ? categoryOrder.reduce((sum, cat) => sum + selection[cat].filter((id, i) => isHit(cat, id, i)).length, 0) : 0;
  const choose = (id: string) => { setSelection(current => ({ ...current, [category]: current[category].includes(id) ? current[category].filter(v => v !== id) : current[category].length < limit ? [...current[category], id] : current[category] })); setDirty(true); setMessage(''); };
  const save = async () => {
    if (!state.user) { openAuth('register'); return; }
    setBusy(true); setMessage('');
    try { await mutate('/api/competition/forecast', 'PUT', { phase, selection }); setDirty(false); setMessage('Pronóstico guardado. Puedes cambiarlo hasta el cierre.'); try { localStorage.removeItem(draftKey(phase)); } catch { /* Ya está en la cuenta. */ } void refresh(); }
    catch (error) { setMessage((error as Error).message); } finally { setBusy(false); }
  };

  return <section className="five-picker phase-forecasts" aria-labelledby="phase-forecast-title">
    <header className="section-heading"><div><span className="mini-label">La quiniela por fases</span><h2 id="phase-forecast-title">Pases, finalistas <span className="serif">y premios.</span></h2><p>Cada fase se cierra antes de que se conozca el fallo oficial. Al publicarse, verás tus aciertos aquí y sumarán en la Liga.</p></div></header>
    <div className="mode-switch phase-tabs" aria-label="Fase del pronóstico">{visible.map(p => <button key={p} aria-pressed={phase === p} className={phase === p ? 'is-active' : ''} onClick={() => { setPhase(p); setSearch(''); if (!cats(p).includes(category)) setCategory(cats(p)[0] ?? 'Comparsa'); }}>{titles[p].title}</button>)}</div>
    <p className="phase-forecast-text">{titles[phase].text} {open ? competition.config.forecasts[phase].closesAt ? `Cierra el ${formatDate(competition.config.forecasts[phase].closesAt!)}.` : '' : ''}</p>
    {!open && <p className="service-notice">{published ? 'El fallo oficial de esta fase ya se ha publicado.' : window?.reason || 'Pronóstico cerrado'}.{saved ? ' Tu pronóstico guardado se conserva.' : ''}</p>}
    {published && saved && <p className="phase-forecast-score"><strong>{hits}/{total}</strong> aciertos · {total ? Math.round(hits / total * 100) : 0} %</p>}
    <div className="five-category-progress">{cats(phase).map(cat => <button key={cat} className={category === cat ? 'is-selected' : ''} data-category={cat} onClick={() => { setCategory(cat); setSearch(''); }} aria-pressed={category === cat}><strong>{categoryDesign[cat].plural}</strong><span>{selection[cat].length}/{limits[cat]}</span></button>)}</div>
    {picks.length > 0 && <ol className="phase-picks" aria-label={`Tu pronóstico de ${categoryDesign[category].plural.toLowerCase()}`}>{picks.map((id, i) => { const group = state.catalog.groups.find(g => g.id === id); const hit = published ? isHit(category, id, i) : undefined; return <li key={id} data-hit={hit}><span>{phase === 'final' ? `${i + 1}º` : String(i + 1).padStart(2, '0')}</span><strong>{group?.name ?? id}</strong>{published ? <small>{hit ? exact(category, id, i) ? 'Acertada · puesto exacto' : 'Acertada' : 'No acertada'}</small> : <button aria-label={`Quitar ${group?.name ?? id}`} disabled={!open || busy} onClick={() => choose(id)}>×</button>}</li>; })}</ol>}
    {open && <>
      <label className="search-label five-search"><Search size={18} aria-hidden="true" /><span className="sr-only">Buscar agrupación o autor</span><input type="search" value={search} placeholder="Buscar agrupación o autor…" onChange={e => setSearch(e.target.value)} /></label>
      <div className="choice-grid five-choices">{state.catalog.groups.filter(g => g.category === category && normalizeText(`${g.name} ${g.author}`).includes(normalizeText(search))).map(group => { const selected = picks.includes(group.id); return <motion.button whileTap={{ scale: 0.98 }} key={group.id} type="button" className={`choice-card ${selected ? 'is-selected' : ''}`} data-category={category} aria-pressed={selected} disabled={busy || (!selected && picks.length >= limit)} onClick={() => choose(group.id)}><span>{group.category}</span><strong>{group.name}</strong><small>{group.author || group.locality || 'COAC 2027'}</small><b>{selected ? phase === 'final' ? `✓ ${picks.indexOf(group.id) + 1}º en mi final` : '✓ Elegida' : 'Elegir'}</b></motion.button>; })}</div>
      <div className="five-save-bar"><div><strong>{total} {total === 1 ? 'agrupación elegida' : 'agrupaciones elegidas'}</strong><span>{dirty ? 'Cambios sin guardar' : saved ? `Guardado el ${formatDate(saved.updatedAt)}` : 'Aún no has guardado este pronóstico'}</span></div><button className="action-button action-blue" onClick={() => { void save(); }} disabled={busy || !dirty && !!saved}>{busy ? 'Guardando…' : state.user ? 'Guardar pronóstico' : 'Registrarme y guardar'}<ArrowRight size={17} /></button></div>
    </>}
    <ResourceMessage error={official.error} loading={false} reload={official.reload} />
    {message && <p className="service-notice" role="status">{message}</p>}
  </section>;
}

'use client';
import { useState } from 'react';
import { motion } from 'framer-motion';
import type { Performance } from '@/lib/types';
import { TrafficBadge } from './competition-ui';
import { QuickVote } from './live-stage';
import { useApp } from './app-provider';
import { stageOf } from '@/lib/stage';
import { Bell } from 'lucide-react';
import { calendarReminder } from '@/lib/reminder';
import { votingMode } from '@/lib/live';
export function GroupCard({ performance, index = 0, aguja = false }: { performance: Performance; index?: number; aguja?: boolean }) {
  const { state, openAuth, saveVote, favorite } = useApp(); const { group } = performance;
  const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false); const [savingFavorite, setSavingFavorite] = useState(false); const [needleScore, setNeedleScore] = useState(7);
  const saved = state.personal.favorites.includes(group.id);
  const voted = state.personal.votes.filter(v => v.performanceId === (aguja ? `aguja_${group.id}` : performance.id));
  const votedTypes = voted.map(v => v.votingType === 'Avanzado' ? 'avanzado' : v.votingType === 'Apto/No Apto' ? 'apto/no apto' : 'aguja');
  const completed = aguja ? votedTypes.includes('aguja') : votedTypes.includes('avanzado') && votedTypes.includes('apto/no apto');
  const { live } = useApp();
  // La votación la abre el directo: una actuación se vota mientras su ventana esté abierta; la Aguja, una vez que la agrupación ha actuado.
  const mode = votingMode(live); const daily = live?.daily?.enabled ? live.daily : null;
  const enabled = state.catalog.edition.votingOpen && mode && (aguja || !!live?.openPerformances.includes(performance.id));
  // Con la votación diaria, una actuación cerrada dice cuándo se abre en lugar de «cerrada».
  const opensLater = !enabled && !!daily && !aguja && performance.scheduled !== false && (daily.performances.includes(performance.id) ? !daily.open : Date.parse(performance.actTime) > Date.now());
  const send = async (type: string, score: number, details?: unknown) => {
    setBusy(true); try { if (await saveVote(aguja ? `aguja_${group.id}` : performance.id, aguja ? 'aguja' : type === 'avanzado' ? 'advanced' : 'apto', score, details)) setOpen(false); } finally { setBusy(false); }
  };
  const preview = !aguja && (stageOf(state.competition?.config) === 'antes' || !mode) && !completed;
  const statusKey = preview ? 'soon' : completed ? 'done' : performance.scheduled === false ? 'pending' : opensLater ? 'soon' : !enabled ? 'closed' : votedTypes.length ? 'partial' : 'open';
  const statusText = preview ? 'Se votará durante el concurso' : completed ? (enabled ? 'Votado · puedes corregirlo' : 'Ya has votado. ¡Gracias!') : performance.scheduled === false ? 'Actuación pendiente de programar' : opensLater ? (daily!.performances.includes(performance.id) ? `Votación desde las ${daily!.openTime}` : `Se vota su día desde las ${daily!.openTime}`) : !enabled ? 'Votación cerrada' : votedTypes.length ? 'Te queda otra forma de votar' : aguja ? 'Puntúa el tipo del 1 al 10' : 'Apto / No apto o por puntuación';
  return <>
    <motion.article className="group-card" data-category={group.category} aria-label={group.name}
      initial={{ opacity: 0, y: 22 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '0px 0px -40px 0px' }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1], delay: Math.min(index % 9, 8) * 0.05 }} whileHover={{ y: -4 }}>
      <div className="card-topline"><span className="group-category">{group.category}</span><span className="card-edition">{group.needsReview ? 'Nombre por revisar' : state.catalog.edition.demo ? 'Ejemplo' : state.catalog.edition.name}</span></div>
      <div className="group-content"><h3>{state.competition?.config.modules.evolution !== false ? <a href={`?grupo=${encodeURIComponent(group.id)}#evolucion`} onClick={e => { e.preventDefault(); window.history.pushState(null, '', `?grupo=${encodeURIComponent(group.id)}#evolucion`); window.dispatchEvent(new Event('hashchange')); window.scrollTo({top:0,behavior:'instant'}); }} aria-label={`Ver ficha y evolución de ${group.name}`}>{group.name}</a> : group.name}</h3><p className="group-author">{group.author || group.locality || 'Autoría sin documentar'}</p>{group.description && <p className="group-description">{group.description}</p>}</div>
      <div className="card-bottom">
        <div className="card-meta"><p className="card-status" data-status={statusKey}>{statusText}</p>{!preview && !opensLater && state.competition?.config.modules.traffic && performance.scheduled !== false && !aguja && <TrafficBadge compact traffic={state.competition.traffic[performance.id]} />}</div>
        <div className="card-actions">{preview ? <span className="vote-soon" aria-label="Votación disponible próximamente">Próximamente</span> : <motion.button whileTap={{ scale: 0.96 }} className="group-vote-button" data-done={completed} disabled={(completed && (aguja || !enabled)) || !enabled || busy} onClick={() => state.user ? setOpen(true) : openAuth('login')}>{completed && enabled && !aguja ? 'Cambiar voto' : completed ? '✓ Votado' : busy ? 'Guardando…' : aguja ? 'Puntuar tipo' : opensLater && daily!.performances.includes(performance.id) ? `A las ${daily!.openTime}` : 'Votar'}</motion.button>}{performance.scheduled !== false && !aguja && Date.parse(performance.actTime) > Date.now() && <motion.button whileTap={{ scale: 0.94 }} className="favorite-button reminder-button" aria-label={`Recordatorio de ${group.name} en tu calendario`} title="Añadir a mi calendario" onClick={() => calendarReminder(group.name, performance.actTime, performance.id, group.category)}><Bell size={16} aria-hidden="true" /></motion.button>}<motion.button whileTap={{ scale: 0.94 }} className={`favorite-button ${saved ? 'is-saved' : ''}`} aria-pressed={saved} aria-label={`${saved ? 'Quitar de favoritas' : 'Guardar'} ${group.name}`} disabled={savingFavorite} onClick={async () => { setSavingFavorite(true); try { await favorite(group.id); } finally { setSavingFavorite(false); } }}>{savingFavorite ? 'Guardando…' : saved ? '♥ Guardada' : '♡ Guardar'}</motion.button></div>
      </div>
    </motion.article>
    {aguja && open ? <NeedleDialog name={group.name} score={needleScore} setScore={setNeedleScore} busy={busy} close={() => setOpen(false)} send={() => { void send('aguja', needleScore); }} /> : open && <Dialog open onOpenChange={setOpen}><DialogContent><span className="mini-label">{group.category}</span><DialogTitle className="auth-title">{group.name}</DialogTitle><DialogDescription>Un toque para tu veredicto. Si quieres, puntúa como jurado.</DialogDescription><QuickVote performance={{ performanceId: performance.id, sessionId: '', number: null, groupId: group.id, name: group.name, category: group.category, locality: group.locality || '', author: group.author, director: group.director || '', imageUrl: '', estimatedAt: performance.actTime, withdrawn: false, vote: { open: enabled, opened: true, closesAt: null } }} /></DialogContent></Dialog>}
  </>;
}
import { Dialog, DialogContent, DialogTitle, DialogDescription } from './ui/dialog';
function NeedleDialog({ name, score, setScore, busy, close, send }: { name: string; score: number; setScore: (score: number) => void; busy: boolean; close: () => void; send: () => void }) {
  return <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}><DialogContent><span className="mini-label">Aguja de Oro</span><DialogTitle className="auth-title">{name}</DialogTitle><DialogDescription>Valora el diseño y la puesta en escena del tipo. Un voto por agrupación.</DialogDescription><motion.div key={score} className="needle-score" initial={{ scale: 0.85, opacity: 0.4 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 22 }} aria-live="polite">{score}<small>/10</small></motion.div><label className="sr-only" htmlFor="needle-score">Puntuación del tipo</label><input id="needle-score" type="range" min="1" max="10" value={score} onChange={e => setScore(Number(e.target.value))} /><div className="flex justify-between text-xs text-muted-foreground"><span>1 · Puede mejorar</span><span>10 · Espectacular</span></div><button className="action-button action-blue" onClick={send} disabled={busy}>{busy ? 'Guardando…' : 'Guardar mi voto'}</button></DialogContent></Dialog>;
}

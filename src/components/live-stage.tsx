'use client';
import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, CalendarDays, Check, Clock3, Coffee, Gavel, MapPin, PauseCircle, Radio, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useApp } from './app-provider';
import { JuryVote } from './jury-vote';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';
import { useNow } from '@/hooks/use-now';
import { countdownParts, madridTime, phaseNames, votingMode, type LivePerformance, type LiveSession, type LiveView } from '@/lib/live';
import type { ActiveView, Group } from '@/lib/types';

export function Countdown({ target, label }: { target: string | null; label: string }) {
  const now = useNow(1000); const parts = countdownParts(target, now);
  if (!parts) return <p className="live-countdown is-pending">Fecha oficial por confirmar</p>;
  if (parts.done) return <p className="live-countdown is-done" role="status">¡Está a punto de empezar!</p>;
  const cells = [[parts.days, 'días'], [parts.hours, 'horas'], [parts.minutes, 'min'], [parts.seconds, 'seg']] as const;
  return <div className="live-countdown" role="timer" aria-label={`${label}: ${parts.days} días, ${parts.hours} horas y ${parts.minutes} minutos`}>
    {cells.map(([value, unit], i) => (i > 0 || value > 0) && <span key={unit}><strong>{String(value).padStart(2, '0')}</strong><small>{unit}</small></span>)}
  </div>;
}

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase('es-ES') + text.slice(1);
export const sessionTitle = (session: { name: string; phase: string }) => { const phase = phaseNames[session.phase] || session.phase; return session.name.toLocaleLowerCase('es-ES').includes(phase.toLocaleLowerCase('es-ES')) ? session.name : `${session.name} · ${phase}`; };
export function SessionLine({ session }: { session: LiveSession }) {
  return <p className="live-session-line"><CalendarDays size={16} aria-hidden="true" /><span>{sessionTitle(session)}</span><span>{session.startsAt ? capitalize(madridTime(session.startsAt, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })) + ' h' : `${session.date} · ${session.time}`}</span>{session.location && <span><MapPin size={14} aria-hidden="true" />{session.location}</span>}</p>;
}

function Lineup({ sessionId, live }: { sessionId: string; live: LiveView }) {
  const { state } = useApp();
  const items = useMemo(() => {
    if (live.session?.id === sessionId && live.lineup.length) return live.lineup;
    const session = state.catalog.sessions.find(s => s.id === sessionId); if (!session) return [];
    return [...session.performances].sort((a, b) => Date.parse(a.actTime) - Date.parse(b.actTime)).map((p, i) => { const g = state.catalog.groups.find(x => x.id === p.groupId); return g && { performanceId: p.id, groupId: g.id, name: g.name, category: g.category, number: i + 1, estimatedAt: p.actTime, state: 'upcoming' as const, voteOpen: false }; }).filter(Boolean) as LiveView['lineup'];
  }, [sessionId, live, state.catalog]);
  if (!items.length) return null;
  return <ol className="live-lineup" aria-label="Orden de actuación">{items.map(item => <li key={item.performanceId} data-state={item.state} data-category={item.category}><span className="lineup-number">{item.state === 'withdrawn' ? '—' : item.number}</span><span className="lineup-name">{item.name}<small>{item.category}{item.state === 'withdrawn' ? ' · Baja' : item.state === 'current' ? ' · En escena' : ''}</small></span>{item.voteOpen && <span className="lineup-open">Votación abierta</span>}</li>)}</ol>;
}

/** APTO, NO APTO y PUNTUAR COMO JURADO para una actuación. Confirmación solo cuando el servidor ha guardado el voto. */
export function QuickVote({ performance, compact = false }: { performance: LivePerformance; compact?: boolean }) {
  const { state, saveVote, live } = useApp(); const [busy, setBusy] = useState<'apto' | 'no' | null>(null); const [jury, setJury] = useState(false);
  const group: Group = state.catalog.groups.find(g => g.id === performance.groupId) || { id: performance.groupId, name: performance.name, category: performance.category, author: performance.author, imageUrl: '', imageHint: '' };
  const mine = state.personal.votes.filter(v => v.performanceId === performance.performanceId);
  const binary = mine.find(v => v.votingType === 'Apto/No Apto'); const juryVote = mine.find(v => v.votingType === 'Avanzado');
  const open = performance.vote.open;
  const vote = async (value: 0 | 1) => { setBusy(value ? 'apto' : 'no'); try { await saveVote(performance.performanceId, 'apto', value); } finally { setBusy(null); } };
  if (!open && !binary && !juryVote) return <p className="quick-closed">{performance.vote.opened ? 'La votación de esta actuación está cerrada.' : live?.daily?.enabled ? `La votación se abre a las ${live.daily.openTime} del día de su actuación.` : 'La votación se abrirá cuando salga al escenario.'}</p>;
  return <div className={`quick-vote ${compact ? 'is-compact' : ''}`}>
    <div className="quick-binary" role="group" aria-label={`Tu veredicto para ${performance.name}`}>
      {([[1, 'APTO', ThumbsUp, 'apto'], [0, 'NO APTO', ThumbsDown, 'no']] as const).map(([value, label, Icon, key]) => {
        const chosen = binary && binary.apto === !!value;
        return <motion.button key={key} whileTap={{ scale: 0.95 }} className={`quick-button is-${key}`} aria-pressed={!!chosen} disabled={!open || !!busy} onClick={() => { void vote(value); }}>
          {busy === key ? <span className="quick-spinner" aria-hidden="true" /> : chosen ? <Check size={compact ? 22 : 30} strokeWidth={3} aria-hidden="true" /> : <Icon size={compact ? 22 : 30} aria-hidden="true" />}
          <strong>{label}</strong>{busy === key && <span className="sr-only">Guardando…</span>}
        </motion.button>;
      })}
    </div>
    <AnimatePresence>{binary && <motion.p key={String(binary.apto) + (binary.updatedAt || binary.createdAt)} className="quick-confirm" role="status" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}><Check size={16} aria-hidden="true" />Voto guardado: {binary.apto ? 'Apto' : 'No apto'}{open && ' · Puedes cambiarlo'}</motion.p>}</AnimatePresence>
    <button className={`quick-jury ${juryVote ? 'is-done' : ''}`} disabled={!open} onClick={() => setJury(true)}><Gavel size={19} aria-hidden="true" /><span>{juryVote ? `Tu nota de jurado: ${juryVote.score?.toFixed(2)} / 100` : 'PUNTUAR COMO JURADO'}</span>{open && <ArrowRight size={18} aria-hidden="true" />}</button>
    <Dialog open={jury} onOpenChange={setJury}><DialogContent className="jury-dialog"><span className="mini-label">{group.category} · Modo jurado</span><DialogTitle className="auth-title">{group.name}</DialogTitle><DialogDescription>Puntúa cada parte del repertorio con los pesos de las bases. El total se calcula solo.</DialogDescription>
      <JuryVote group={group} performanceId={performance.performanceId} previous={juryVote?.details || null} canSubmit={open} onCancel={() => setJury(false)} onSubmit={async details => { const ok = await saveVote(performance.performanceId, 'advanced', 0, details); if (ok) setJury(false); return ok; }} />
    </DialogContent></Dialog>
  </div>;
}

function NowOnStage({ performance, paused }: { performance: LivePerformance; paused: boolean }) {
  return <motion.article key={performance.performanceId} className="live-now" data-category={performance.category} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }} aria-labelledby="live-now-name">
    <div className="live-now-top"><span className={`live-pill ${paused ? 'is-paused' : ''}`}>{paused ? <><PauseCircle size={14} aria-hidden="true" />EN PAUSA</> : <><i aria-hidden="true" />EN DIRECTO</>}</span>{performance.number && <span className="live-number">Actuación nº {performance.number}</span>}</div>
    <div className="live-now-body">
      {performance.imageUrl && <img className="live-photo" src={performance.imageUrl} alt="" loading="lazy" />}
      <div><span className="live-category">{performance.category}</span><h2 id="live-now-name">{performance.name}</h2><p className="live-origin">{[performance.locality, performance.author].filter(Boolean).join(' · ') || 'Procedencia por confirmar'}</p></div>
    </div>
    <QuickVote performance={performance} />
  </motion.article>;
}

/** Bloque principal del directo y de la previa. Se actualiza solo, sin recargar la página. */
export function LiveStage({ onNavigate, preview = false, view }: { onNavigate?: (view: ActiveView) => void; preview?: boolean; view?: LiveView | null }) {
  const { live: fromContext, state, openAuth } = useApp(); const live = view ?? fromContext; const now = useNow(5000);
  if (!live) return <section className="live-stage is-loading" aria-busy="true"><span className="sr-only">Cargando el directo…</span></section>;
  const notice = live.notice ? <p className="live-notice" role="status"><Clock3 size={16} aria-hidden="true" />{live.notice}</p> : null;

  if (!votingMode(live)) {
    const first = live.contest.firstSession;
    return <section className="live-stage is-precontest" aria-labelledby="live-title">{notice}
      <span className="mini-label">COAC 2027 · Gran Teatro Falla</span>
      <h2 id="live-title">{first ? 'Se abre el telón en' : 'Cuenta atrás para el COAC 2027'}</h2>
      <Countdown target={live.contest.startsAt} label="Tiempo para la primera sesión" />
      {first ? <SessionLine session={first} /> : <p className="live-session-line">Publicaremos el orden de actuación en cuanto sea oficial.</p>}
      {first && <details className="live-lineup-box" open={!preview}><summary>Orden de actuación de la primera sesión</summary><Lineup sessionId={first.id} live={live} /></details>}
      <ol className="live-how" aria-label="Cómo votar"><li><strong>1</strong>Entra con tu cuenta gratuita.</li><li><strong>2</strong>Cuando salga una agrupación, aparecerá aquí.</li><li><strong>3</strong>Pulsa APTO o NO APTO. Si quieres, puntúa como jurado.</li></ol>
      {!preview && <div className="live-actions">{!state.user && <button className="action-button action-yellow" onClick={() => openAuth('register')}>Crear mi cuenta para votar <ArrowRight size={18} /></button>}{onNavigate && <button className="action-button action-white" onClick={() => onNavigate('funciones')}>Ver calendario y agrupaciones</button>}</div>}
    </section>;
  }

  const lingering = live.previous && live.previous.vote.open ? live.previous : null;
  const closing = lingering?.vote.closesAt ? madridTime(lingering.vote.closesAt) : '';
  if ((live.status === 'live' || live.status === 'paused') && live.current) return <section className="live-stage is-live" aria-label="Directo">{notice}
    {live.session && <p className="live-kicker"><Radio size={15} aria-hidden="true" />{sessionTitle(live.session)}</p>}
    <AnimatePresence mode="wait"><NowOnStage performance={live.current} paused={live.status === 'paused'} /></AnimatePresence>
    {lingering && <div className="live-lingering"><p>Aún puedes votar a <strong>{lingering.name}</strong>{closing && <> hasta las {closing} h</>}.</p><QuickVote performance={lingering} compact /></div>}
    {live.next && <p className="live-next">A continuación: <strong>{live.next.name}</strong> <span>{live.next.category}</span></p>}
  </section>;

  if (live.status === 'live' || live.status === 'break' || live.status === 'paused') return <section className="live-stage is-waiting" aria-label="Directo">{notice}
    {live.session && <p className="live-kicker"><Radio size={15} aria-hidden="true" />{sessionTitle(live.session)}</p>}
    {live.status === 'break' ? <><h2><Coffee size={26} aria-hidden="true" /> Descanso</h2><Countdown target={live.breakUntil} label="Tiempo para reanudar" /></> : live.status === 'paused' ? <h2><PauseCircle size={26} aria-hidden="true" /> Directo en pausa</h2> : <h2>La sesión está empezando</h2>}
    {live.next && <p className="live-next">Sale ahora: <strong>{live.next.name}</strong> <span>{live.next.category}</span></p>}
    {lingering && <div className="live-lingering"><p>Aún puedes votar a <strong>{lingering.name}</strong>{closing && <> hasta las {closing} h</>}.</p><QuickVote performance={lingering} compact /></div>}
    {live.session && <details className="live-lineup-box"><summary>Orden de actuación</summary><Lineup sessionId={live.session.id} live={live} /></details>}
  </section>;

  const upcoming = live.nextSession; void now;
  return <section className="live-stage is-between" aria-label="Próxima sesión">{notice}
    <span className="mini-label">{live.status === 'finished' ? 'Sesión terminada · Gracias por votar' : 'COAC 2027 en marcha'}</span>
    <h2>{upcoming ? 'Próxima sesión en' : 'No hay más sesiones programadas'}</h2>
    {upcoming && <><Countdown target={upcoming.startsAt} label="Tiempo para la próxima sesión" /><SessionLine session={upcoming} /><details className="live-lineup-box"><summary>Orden de actuación</summary><Lineup sessionId={upcoming.id} live={live} /></details></>}
    {lingering && <div className="live-lingering"><p>Aún puedes votar a <strong>{lingering.name}</strong>{closing && <> hasta las {closing} h</>}.</p><QuickVote performance={lingering} compact /></div>}
    {onNavigate && !preview && <div className="live-actions"><button className="action-button action-white" onClick={() => onNavigate('rankings')}>Ver clasificaciones</button></div>}
  </section>;
}

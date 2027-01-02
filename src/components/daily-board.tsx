'use client';
import { motion } from 'framer-motion';
import { ArrowRight, CheckCircle2, Clock3 } from 'lucide-react';
import { useApp } from './app-provider';
import { GroupCard } from './group-card';
import { Countdown, SessionLine } from './live-stage';
import { useNow } from '@/hooks/use-now';
import { madridTime } from '@/lib/live';
import type { ActiveView, Performance } from '@/lib/types';

const dayKey = (value: string | number) => madridTime(new Date(value).toISOString(), { year: 'numeric', month: '2-digit', day: '2-digit' });

/**
 * Lo primero de la portada durante el concurso: las agrupaciones de la sesión del día (o de la próxima) y su votación.
 * La votación se abre sola a la hora fijada (20:00 por defecto) y la tarjeta de cada agrupación lo indica.
 */
export function DailyBoard({ onNavigate }: { onNavigate: (view: ActiveView) => void }) {
  const { live, state, openAuth } = useApp(); const now = useNow(15000);
  const daily = live?.daily;
  if (!live || !daily?.enabled || !daily.session) return null;
  const session = daily.session;
  const opensAt = daily.opensAt ? Date.parse(daily.opensAt) : NaN; const open = daily.open || (Number.isFinite(opensAt) && opensAt <= now);
  const isToday = dayKey(opensAt) === dayKey(now);
  const closesTomorrow = daily.closesAt && dayKey(daily.closesAt) !== dayKey(now);
  const performances: Performance[] = daily.performances.map(id => {
    const perf = state.catalog.sessions.find(s => s.id === session.id)?.performances.find(p => p.id === id);
    const group = perf && state.catalog.groups.find(g => g.id === perf.groupId);
    return group ? ({ id, actTime: perf.actTime, group, scheduled: true } as Performance) : null;
  }).filter((p): p is Performance => !!p);
  const votedIds = new Set(state.personal.votes.filter(v => v.votingType === 'Apto/No Apto').map(v => v.performanceId));
  const voted = performances.filter(p => votedIds.has(p.id)).length;
  const sessionToday = session.startsAt ? dayKey(session.startsAt) === dayKey(now) : isToday;
  const title = open ? (sessionToday ? 'Vota las agrupaciones de hoy' : 'Vota las agrupaciones de anoche') : isToday ? 'Hoy en el Falla' : 'Próxima sesión';
  const when = open
    ? `Votación abierta hasta ${closesTomorrow ? 'mañana' : 'hoy'} a las ${daily.closeTime} h`
    : isToday ? `Las votaciones se abren hoy a las ${daily.openTime} h` : `Las votaciones se abren el ${madridTime(daily.opensAt, { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '')} a las ${daily.openTime} h`;
  return <section className={`daily-board ${open ? 'is-open' : 'is-waiting'}`} aria-labelledby="daily-title">
    <div className="daily-head">
      <span className="mini-label">COAC 2027 · Gran Teatro Falla</span>
      <h2 id="daily-title">{title}</h2>
      <SessionLine session={session} />
      <motion.p className={`daily-status ${open ? 'is-open' : ''}`} role="status" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
        {open ? <><i className="daily-dot" aria-hidden="true" /><strong>{when}</strong></> : <><Clock3 size={18} aria-hidden="true" /><strong>{when}</strong></>}
      </motion.p>
      {!open && isToday && <Countdown target={daily.opensAt} label="Tiempo para abrir las votaciones" />}
      {open && state.user && performances.length > 0 && <p className="daily-progress"><CheckCircle2 size={16} aria-hidden="true" />Has votado {voted} de {performances.length}</p>}
      {!state.user && <div className="daily-actions"><button className="action-button action-yellow" onClick={() => openAuth('register')}>Crea tu cuenta gratis para votar <ArrowRight size={18} /></button><button className="hero-link" onClick={() => openAuth('login')}>Ya tengo cuenta</button></div>}
    </div>
    <div className="group-grid daily-grid">{performances.map((p, i) => <GroupCard key={p.id} performance={p} index={i} />)}</div>
    <button className="text-link daily-more" onClick={() => onNavigate('funciones')}>Ver todo el calendario <ArrowRight size={18} /></button>
  </section>;
}

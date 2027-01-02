'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, ArrowDown, ArrowUp, Check, ChevronLeft, Clock3, ChevronRight, Coffee, Lock, LockOpen, Pause, Play, Power, Radio, RefreshCw, Rocket, Square, UserX, Wand2, X } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { madridTime, phaseNames, type LiveAdmin } from '@/lib/live';
import { useApp } from './app-provider';
import { LiveStage, sessionTitle } from './live-stage';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from './ui/alert-dialog';

const actionNames: Record<string, string> = { start_contest: 'INICIAR COAC 2027', stop_contest: 'Detener el concurso', schedule: 'Fecha anunciada', start_session: 'Iniciar sesión', start_performance: 'Comenzar actuación', next: 'Siguiente agrupación', previous: 'Volver a la anterior', open_vote: 'Abrir votación', close_vote: 'Cerrar votación', break: 'Descanso', resume: 'Reanudar', pause: 'Pausar el directo', reorder: 'Cambiar el orden', withdraw: 'Baja', finish_session: 'Finalizar sesión', automation: 'Automatismo', notice: 'Aviso público', daily: 'Votación diaria' };
const statusNames = { idle: 'Sin sesión', live: 'En directo', break: 'Descanso', paused: 'En pausa', finished: 'Sesión terminada' } as const;

/** Panel del directo para usarlo con una mano desde el móvil. */
export function LiveControl() {
  const { refreshLive, refresh } = useApp();
  const [data, setData] = useState<LiveAdmin | null>(null); const [busy, setBusy] = useState(''); const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [confirm, setConfirm] = useState<null | { title: string; text: string; run: () => void; danger?: boolean }>(null);
  const [sessionId, setSessionId] = useState(''); const [breakMinutes, setBreakMinutes] = useState(15); const [notice, setNotice] = useState(''); const [delay, setDelay] = useState(0); const editing = useRef(false);
  const load = useCallback(async () => { try { const next = await api<LiveAdmin>('/api/admin/live'); setData(next); if (!editing.current) { setNotice(next.live.notice); setDelay(next.live.delayMinutes); } } catch (err) { setMessage({ tone: 'error', text: (err as Error).message }); } }, []);
  useEffect(() => { void load(); const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 5000); return () => clearInterval(t); }, [load]);
  useEffect(() => { if (data && !sessionId) setSessionId(data.view.session?.id || data.view.nextSession?.id || data.sessions[0]?.id || ''); }, [data, sessionId]);
  const send = async (action: string, extra: Record<string, unknown> = {}) => {
    if (!data) return; setBusy(action); setMessage(null);
    try { const next = await api<LiveAdmin>('/api/admin/live', 'POST', { action, revision: data.revision, ...extra }); setData(next); setMessage({ tone: 'ok', text: `Hecho: ${actionNames[action] || action}.` }); void refreshLive(); if (action === 'start_contest' || action === 'stop_contest') void refresh(); if (navigator.vibrate) navigator.vibrate(30); }
    catch (err) { setMessage({ tone: 'error', text: (err as Error).message }); if (err instanceof ApiError && err.status === 409) await load(); }
    finally { setBusy(''); }
  };
  if (!data) return <section className="live-control"><p className="service-notice" role="status">{message?.text || 'Cargando el directo…'}</p></section>;
  const { view, live } = data; const started = view.contest.started; const session = data.sessions.find(s => s.id === (view.session?.id || sessionId));
  const name = (id?: string | null) => view.lineup.find(l => l.performanceId === id)?.name || id || '';
  const count = (id: string | undefined, type: string) => data.counts.find(c => c.performance_id === id && c.voting_type === type);
  const ask = (title: string, text: string, run: () => void, danger = false) => setConfirm({ title, text, run, danger });
  const Big = ({ action, label, icon: Icon, tone = 'white', extra, disabled, confirmText }: { action: string; label: string; icon: typeof Play; tone?: string; extra?: Record<string, unknown>; disabled?: boolean; confirmText?: string }) =>
    <motion.button whileTap={{ scale: 0.96 }} className={`live-big is-${tone}`} disabled={!!busy || disabled} onClick={() => confirmText ? ask(label, confirmText, () => { void send(action, extra); }) : void send(action, extra)}>{busy === action ? <RefreshCw size={22} className="animate-spin" aria-hidden="true" /> : <Icon size={22} aria-hidden="true" />}<span>{label}</span></motion.button>;
  const inSession = ['live', 'break', 'paused'].includes(view.status);
  const primary = !started ? null : !inSession ? { action: 'start_session', label: `Iniciar ${session?.name || 'sesión'}`, extra: { sessionId }, icon: Play } : view.status === 'break' || view.status === 'paused' ? { action: 'resume', label: 'Reanudar', extra: {}, icon: Play } : view.next ? { action: 'next', label: view.current ? `Siguiente: ${view.next.name}` : `Comenzar: ${view.next.name}`, extra: {}, icon: ChevronRight } : { action: 'finish_session', label: 'Finalizar sesión', extra: {}, icon: Square };

  return <section className="live-control" aria-labelledby="live-control-title">
    <header className="live-control-head"><div><span className="mini-label">Panel del directo</span><h2 id="live-control-title">{started ? statusNames[view.status] : live.dailyVoting ? 'Votación diaria' : 'Antes del concurso'}</h2>{view.session && <p>{sessionTitle(view.session)}</p>}</div>
      <button className={`automation-toggle ${live.automation ? 'is-on' : ''}`} aria-pressed={live.automation} disabled={!!busy} onClick={() => { void send('automation', { enabled: !live.automation }); }}><Wand2 size={18} aria-hidden="true" />Automatismo {live.automation ? 'activado' : 'desactivado'}</button></header>
    {message && <p className={`live-message is-${message.tone}`} role={message.tone === 'error' ? 'alert' : 'status'}>{message.tone === 'error' ? <AlertTriangle size={17} aria-hidden="true" /> : <Check size={17} aria-hidden="true" />}{message.text}</p>}

    <div className={`daily-card ${live.dailyVoting ? 'is-on' : ''}`}><div><h3><Clock3 size={20} aria-hidden="true" /> Votación diaria automática</h3>
      <p>{live.dailyVoting ? `Cada día de sesión, sus agrupaciones se pueden votar desde las ${live.dailyOpenTime} hasta las ${live.dailyCloseTime} del día siguiente (hora de Madrid). No hace falta pulsar nada.` : 'Desactivada: solo se vota cuando abres cada votación desde este panel, tras INICIAR COAC 2027.'}</p>
      {view.daily?.session && live.dailyVoting && <p className="small-note">{view.daily.open ? 'Abierta ahora' : 'Próxima apertura'}: {sessionTitle(view.daily.session)} · {madridTime(view.daily.open ? view.daily.closesAt : view.daily.opensAt, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} h{view.daily.open ? ' (cierre)' : ''}</p>}</div>
      <button className={`automation-toggle ${live.dailyVoting ? 'is-on' : ''}`} aria-pressed={live.dailyVoting} disabled={!!busy} onClick={() => live.dailyVoting ? ask('¿Desactivar la votación diaria?', 'Se cerrarán al momento las votaciones abiertas por horario. Los votos ya guardados se conservan.', () => { void send('daily', { enabled: false }); }, true) : void send('daily', { enabled: true })}>{live.dailyVoting ? 'Activada' : 'Desactivada'}</button>
      <div className="daily-times"><label className="live-field live-inline">Apertura<input type="time" defaultValue={live.dailyOpenTime} onBlur={e => { if (e.target.value && e.target.value !== live.dailyOpenTime) void send('daily', { enabled: live.dailyVoting, openTime: e.target.value }); }} /></label><label className="live-field live-inline">Cierre<input type="time" defaultValue={live.dailyCloseTime} onBlur={e => { if (e.target.value && e.target.value !== live.dailyCloseTime) void send('daily', { enabled: live.dailyVoting, closeTime: e.target.value }); }} /></label></div>
    </div>

    {!started && <div className="start-card"><h3><Rocket size={22} aria-hidden="true" /> INICIAR COAC 2027</h3><p>{live.dailyVoting ? 'Opcional. Con la votación diaria no hace falta. Púlsalo solo si quieres llevar el directo desde el móvil (agrupación en escena, descansos y avisos); se pulsa una vez, no cada día.' : 'Abre el concurso al público. Hasta entonces ninguna votación real puede guardarse.'}</p>
      <ul className="preflight">{data.preflight.checks.map(c => <li key={c.id} data-ok={c.ok} data-blocking={c.blocking}>{c.ok ? <Check size={16} aria-hidden="true" /> : c.blocking ? <X size={16} aria-hidden="true" /> : <AlertTriangle size={16} aria-hidden="true" />}<span><strong>{c.label}</strong>{c.detail}</span></li>)}</ul>
      <button className="start-button" disabled={!data.preflight.ready || !!busy} onClick={() => ask('¿Iniciar el COAC 2027?', 'Se activará la etapa «Durante el concurso» y podrás abrir votaciones desde este panel. Las votaciones abiertas en ensayos se cerrarán.', () => { void send('start_contest', { confirm: 'INICIAR COAC 2027' }); })}>INICIAR COAC 2027</button>
      {!data.preflight.ready && <p className="start-blocked">Resuelve los puntos marcados con ✕ para poder iniciar.</p>}
      <label className="live-field">Fecha anunciada para la cuenta atrás (si aún no hay calendario)<input type="datetime-local" defaultValue={live.announcedStartAt ? new Date(Date.parse(live.announcedStartAt) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''} onBlur={e => { void send('schedule', { announcedStartAt: e.target.value ? new Date(e.target.value).toISOString() : null }); }} /></label>
    </div>}

    {data.suggestions.length > 0 && <div className="live-suggestions" aria-label="Sugerencias del automatismo">{data.suggestions.map(s => <div key={s.id} className="live-suggestion"><AlertTriangle size={18} aria-hidden="true" /><div><strong>{s.title}</strong><p>{s.reason}</p></div><button className="action-button action-yellow" disabled={!!busy} onClick={() => { void send(s.action, { ...s.params, suggestion: s.id }); }}>Confirmar</button></div>)}</div>}

    {started && <>
      <div className="live-session-pick"><label className="live-field">Sesión<select value={sessionId} onChange={e => setSessionId(e.target.value)} disabled={inSession}>{data.sessions.map(s => <option key={s.id} value={s.id}>{s.finished ? '✓ ' : ''}{s.name}{s.startsAt ? ` · ${madridTime(s.startsAt, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}</option>)}</select></label></div>
      <div className="live-grid">
        <Big action="previous" label="Volver a la anterior" icon={ChevronLeft} disabled={!view.previous} confirmText="La agrupación actual dejará de estar en escena y su votación se cerrará." />
        <Big action="open_vote" label="Abrir votación" icon={LockOpen} tone="green" disabled={!view.current || view.current.vote.open} />
        <Big action="close_vote" label="Cerrar votación" icon={Lock} tone="pink" disabled={!view.current?.vote.open} />
        <Big action="break" label={`Descanso ${breakMinutes} min`} icon={Coffee} extra={{ minutes: breakMinutes }} disabled={!inSession || view.status === 'break'} />
        <Big action={view.status === 'paused' ? 'resume' : 'pause'} label={view.status === 'paused' ? 'Reanudar directo' : 'Pausar el directo'} icon={view.status === 'paused' ? Play : Pause} disabled={!inSession && view.status !== 'paused'} />
        <Big action="finish_session" label="Finalizar sesión" icon={Square} tone="navy" disabled={!inSession} confirmText="Se cerrará la sesión. La votación de la última agrupación sigue abierta los minutos de gracia." />
      </div>
      <label className="live-field live-inline">Minutos de descanso<input type="number" min={1} max={120} value={breakMinutes} onChange={e => setBreakMinutes(Math.min(120, Math.max(1, Number(e.target.value) || 15)))} /></label>

      <div className="live-counts"><div><span>Votos esta sesión</span><strong>{data.tonight.votes}</strong><small>{data.tonight.voters} personas</small></div>{[view.current, view.previous].filter(Boolean).map(p => { const apto = count(p!.performanceId, 'Apto/No Apto'); const jury = count(p!.performanceId, 'Avanzado'); return <div key={p!.performanceId}><span>{p!.name}</span><strong>{(apto?.votes || 0) + (jury?.votes || 0)}</strong><small>{apto ? `${Math.round(apto.average)} % aptos` : 'Sin votos rápidos'}{jury ? ` · jurado ${jury.average.toFixed(1)}` : ''}{p!.vote.open ? ' · abierta' : ' · cerrada'}</small></div>; })}</div>

      {session && <div className="live-order"><h3>Orden de {session.name}</h3><ol>{session.order.map((id, i) => { const item = view.lineup.find(l => l.performanceId === id); const withdrawn = live.withdrawn.includes(id); const label = item?.name || name(id); return <li key={id} data-state={item?.state || (withdrawn ? 'withdrawn' : 'upcoming')}>
        <span className="order-name"><strong>{withdrawn ? '—' : item?.number ?? i + 1}</strong>{label}{item?.state === 'current' && <em>En escena</em>}{withdrawn && <em>Baja</em>}</span>
        <span className="order-actions">
          <button aria-label={`Subir ${label}`} disabled={i === 0 || !!busy} onClick={() => { const order = [...session.order]; [order[i - 1], order[i]] = [order[i], order[i - 1]]; void send('reorder', { sessionId: session.id, order }); }}><ArrowUp size={18} /></button>
          <button aria-label={`Bajar ${label}`} disabled={i === session.order.length - 1 || !!busy} onClick={() => { const order = [...session.order]; [order[i + 1], order[i]] = [order[i], order[i + 1]]; void send('reorder', { sessionId: session.id, order }); }}><ArrowDown size={18} /></button>
          <button aria-label={withdrawn ? `Quitar la baja de ${label}` : `Marcar baja de ${label}`} disabled={!!busy || item?.state === 'current'} onClick={() => withdrawn ? void send('withdraw', { performanceId: id, withdrawn: false }) : ask(`¿Marcar la baja de «${label}»?`, 'Saldrá del orden de actuación y no se podrá votar. Puedes deshacerlo.', () => { void send('withdraw', { performanceId: id, withdrawn: true }); })}><UserX size={18} /></button>
          {inSession && !withdrawn && item?.state !== 'current' && <button aria-label={`Poner en escena a ${label}`} disabled={!!busy} onClick={() => ask(`¿Poner en escena a «${label}»?`, 'Pasará a ser la agrupación actual para el público.', () => { void send('start_performance', { performanceId: id }); })}><Radio size={18} /></button>}
        </span></li>; })}</ol></div>}

      <div className="live-notice-editor"><h3>Aviso para el público</h3><label className="live-field">Texto (vacío para quitarlo)<input value={notice} maxLength={160} onFocus={() => { editing.current = true; }} onBlur={() => { editing.current = false; }} onChange={e => setNotice(e.target.value)} placeholder="La sesión va con 10 minutos de retraso" /></label><label className="live-field live-inline">Retraso sobre el horario (min)<input type="number" min={-120} max={240} value={delay} onChange={e => setDelay(Number(e.target.value) || 0)} /></label><button className="action-button action-white" disabled={!!busy} onClick={() => { void send('notice', { text: notice, delayMinutes: delay }); }}>Publicar aviso</button>
        <label className="live-field live-inline">Cierre de la votación tras dejar el escenario (min)<input type="number" min={0} max={120} defaultValue={live.autoCloseMinutes} onBlur={e => { const m = Math.min(120, Math.max(0, Math.round(Number(e.target.value) || 0))); if (m !== live.autoCloseMinutes) void send('automation', { enabled: live.automation, autoCloseMinutes: m }); }} /></label>
        <label className="live-field live-inline">Duración estimada de cada actuación (min)<input type="number" min={10} max={90} defaultValue={live.slotMinutes} onBlur={e => { const m = Math.min(90, Math.max(10, Math.round(Number(e.target.value) || 30))); if (m !== live.slotMinutes) void send('automation', { enabled: live.automation, slotMinutes: m }); }} /></label></div>
    </>}

    <div className="live-preview"><h3>Lo que ven ahora los usuarios</h3><div className="live-preview-frame" inert aria-label="Vista previa, no interactiva"><LiveStage preview view={view} /></div></div>

    <div className="live-log"><h3>Registro de la noche</h3><ol>{data.log.map(entry => <li key={entry.id}><time>{madridTime(new Date(entry.createdAt).toISOString(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time><span>{actionNames[entry.action] || entry.action}{typeof entry.detail.performanceId === 'string' ? ` · ${name(entry.detail.performanceId)}` : ''}{entry.automatic ? ' · sugerencia confirmada' : ''}</span><small>{entry.actor || '—'}</small></li>)}{!data.log.length && <li>Sin acciones todavía.</li>}</ol></div>

    {started && <div className="live-danger"><button className="text-link danger-text" disabled={!!busy} onClick={() => ask('¿Detener el concurso?', 'Se cerrarán todas las votaciones y el directo volverá al estado previo. Úsalo solo en una emergencia.', () => { void send('stop_contest', { reason: 'Parada de emergencia desde el panel' }); }, true)}><Power size={15} aria-hidden="true" />Detener el concurso (emergencia)</button></div>}

    {primary && <div className="live-primary-bar"><motion.button whileTap={{ scale: 0.97 }} className="live-primary" disabled={!!busy || (primary.action === 'start_session' && !sessionId)} onClick={() => { void send(primary.action, primary.extra); }}>{busy === primary.action ? <RefreshCw size={22} className="animate-spin" aria-hidden="true" /> : <primary.icon size={24} aria-hidden="true" />}<span>{primary.label}</span></motion.button></div>}

    <AlertDialog open={!!confirm} onOpenChange={open => { if (!open) setConfirm(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle className="auth-title">{confirm?.title}</AlertDialogTitle><AlertDialogDescription>{confirm?.text}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction className={confirm?.danger ? 'bg-[#A11450]' : ''} onClick={() => { const run = confirm?.run; setConfirm(null); run?.(); }}>Confirmar</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </section>;
}

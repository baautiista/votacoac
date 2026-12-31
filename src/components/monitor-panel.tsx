'use client';
import { useCallback, useEffect, useState } from 'react';
import { Activity, AlertTriangle, BellRing, CheckCircle2, CircleAlert, Database, DownloadCloud, Info, Loader2, Plus, RefreshCw, Send, ServerCrash, Users } from 'lucide-react';
import { useApp } from './app-provider';
import { api } from '@/lib/api';
import '@/app/tools.css';

interface Alert { level: 'info' | 'warning' | 'critical'; title: string; detail: string }
interface LogEntry { type: 'incident' | 'admin' | 'live' | 'push'; at: number; title: string; detail: string; id?: string; severity?: string; status?: string; actor?: string; automatic?: boolean; source?: string }
interface Monitor {
  generatedAt: number; journey: { day: string; start: number; end: number };
  live: { status?: string; sessionId?: string | null; currentPerformanceId?: string | null; automation?: boolean; notice?: string; updatedAt?: number } | null;
  counts: { usersTotal: number; usersNew: number; sessionsActive: number; online: number; votesTotal: number; votesDay: number; votesHour: number; participantsDay: number };
  participation: { groupId: string; name: string; category: string; votes: number; apto: number; advanced: number; aguja: number }[];
  timeline: { at: number; votes: number }[]; errors: { path: string; code: string; status: number; detail: string | null; created_at: number }[];
  alerts: Alert[]; services: { database: { ok: boolean; latencyMs: number; sizeBytes: number | null }; push: { configured: boolean; subscriptions: number; queued: number }; errorsLastHour: number; votingOpen: boolean; stage: string };
  backup: { at: number; votes: number; by: string } | null; usage: { tables: Record<string, number>; sizeBytes: number | null }; log: LogEntry[];
}
const time = (ts: number) => new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
const dateTime = (ts: number) => new Date(ts).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
const n = (v: number) => v.toLocaleString('es-ES');
const liveLabels: Record<string, string> = { idle: 'Sin directo', live: 'En directo', break: 'Descanso', paused: 'Directo en pausa', finished: 'Sesión terminada' };
const pushKinds = [['session_start', 'Comienza una sesión'], ['ranking_published', 'Clasificación publicada'], ['official_result', 'Fallo oficial'], ['phase_start', 'Nueva fase'], ['forecast_open', 'Pronósticos abiertos'], ['voting_open', 'Votación abierta'], ['session_end', 'Termina la sesión']] as const;

/** Panel de seguimiento de la noche: se actualiza solo cada 30 segundos. */
export function MonitorPanel() {
  const { state } = useApp();
  const [data, setData] = useState<Monitor | null>(null); const [day, setDay] = useState(''); const [error, setError] = useState(''); const [loading, setLoading] = useState(false);
  const load = useCallback(async () => { setLoading(true); try { setData(await api<Monitor>(`/api/admin/monitor${day ? `?day=${day}` : ''}`)); setError(''); } catch (err) { setError((err as Error).message); } finally { setLoading(false); } }, [day]);
  useEffect(() => { void load(); const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30000); return () => clearInterval(timer); }, [load]);
  // Mientras el panel está abierto, ayuda a terminar los avisos que estén enviándose.
  useEffect(() => { if (!data?.services.push.queued) return; const t = setTimeout(() => { void api<{ remaining: number }>('/api/admin/push/pump', 'POST', {}).then(() => load()).catch(() => undefined); }, 1500); return () => clearTimeout(t); }, [data?.services.push.queued, data?.generatedAt, load]);

  const performance = data?.live?.currentPerformanceId ? state.catalog.sessions.flatMap(s => s.performances).find(p => p.id === data.live?.currentPerformanceId) : null;
  const group = performance && state.catalog.groups.find(g => g.id === performance.groupId);
  const session = data?.live?.sessionId && state.catalog.sessions.find(s => s.id === data.live?.sessionId);
  const maxBucket = Math.max(1, ...(data?.timeline.map(b => b.votes) ?? [1])); const maxGroup = Math.max(1, ...(data?.participation.map(g => g.votes) ?? [1]));

  return <div className="monitor">
    <div className="monitor-toolbar">
      <label>Jornada<input type="date" value={day || data?.journey.day || ''} onChange={e => setDay(e.target.value)} /></label>
      <button className="action-button action-white" onClick={() => { void load(); }} disabled={loading}>{loading ? <Loader2 size={17} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={17} aria-hidden="true" />}Actualizar</button>
      {data && <span className="small-note">Actualizado a las {time(data.generatedAt)} · se refresca solo</span>}
    </div>
    {error && <p className="service-notice" role="alert">{error}</p>}
    {!data ? <p className="small-note"><Loader2 size={16} className="animate-spin inline" aria-hidden="true" /> Cargando el seguimiento…</p> : <>
      {data.alerts.length > 0 && <ul className="monitor-alerts" aria-label="Alertas">{data.alerts.map((a, i) => <li key={i} className={`is-${a.level}`}>{a.level === 'critical' ? <ServerCrash size={20} aria-hidden="true" /> : a.level === 'warning' ? <AlertTriangle size={20} aria-hidden="true" /> : <Info size={20} aria-hidden="true" />}<div><strong><span className="sr-only">{a.level === 'critical' ? 'Crítico: ' : a.level === 'warning' ? 'Atención: ' : 'Información: '}</span>{a.title}</strong><span>{a.detail}</span></div></li>)}</ul>}

      <section className="monitor-live" aria-label="Lo que ve el público ahora">
        <span className={`monitor-live-dot is-${data.live?.status || 'idle'}`} aria-hidden="true" />
        <div><span className="mini-label">Lo que ve el público</span><strong>{liveLabels[data.live?.status || 'idle'] || data.live?.status}</strong>
          <p>{session ? session.name : 'Ninguna sesión en marcha'}{group ? ` · En escena: ${group.name}` : ''}{data.live?.automation === false ? ' · Automatismo desactivado' : ''}</p>
          {data.live?.notice && <p className="small-note">Aviso publicado: {data.live.notice}</p>}</div>
        <dl><div><dt>Votaciones</dt><dd>{data.services.votingOpen ? 'Permitidas' : 'Cerradas'}</dd></div><div><dt>Etapa</dt><dd>{data.services.stage === 'durante' ? 'Concurso' : 'Previa'}</dd></div></dl>
      </section>

      <dl className="monitor-kpis">
        <div><dt><Activity size={16} aria-hidden="true" />Conectados ahora</dt><dd>{n(data.counts.online)}</dd><small>Últimos 5 minutos</small></div>
        <div><dt>Votos de la jornada</dt><dd>{n(data.counts.votesDay)}</dd><small>{n(data.counts.votesHour)} en la última hora</small></div>
        <div><dt>Votan esta jornada</dt><dd>{n(data.counts.participantsDay)}</dd><small>Personas distintas</small></div>
        <div><dt>Votos totales</dt><dd>{n(data.counts.votesTotal)}</dd><small>Toda la edición</small></div>
        <div><dt><Users size={16} aria-hidden="true" />Registrados</dt><dd>{n(data.counts.usersTotal)}</dd><small>+{n(data.counts.usersNew)} hoy · {n(data.counts.sessionsActive)} con sesión iniciada</small></div>
        <div><dt><BellRing size={16} aria-hidden="true" />Avisos</dt><dd>{n(data.services.push.subscriptions)}</dd><small>Dispositivos suscritos</small></div>
      </dl>

      <div className="monitor-grid">
        <section className="settings-panel"><h2>Evolución de la participación</h2><p className="small-note">Votos cada 15 minutos (hora de Cádiz).</p>
          {data.timeline.length ? <div className="monitor-timeline" role="img" aria-label={`Votos por cuarto de hora. Máximo ${n(maxBucket)}.`}>{data.timeline.map(b => <span key={b.at} title={`${time(b.at)} · ${n(b.votes)} votos`} style={{ height: `${Math.max(4, (b.votes / maxBucket) * 100)}%` }}><span className="sr-only">{time(b.at)}: {b.votes} votos</span></span>)}</div> : <p className="monitor-empty">Todavía no hay votos en esta jornada.</p>}
          {data.timeline.length > 0 && <div className="monitor-axis"><span>{time(data.timeline[0].at)}</span><span>Máximo {n(maxBucket)} votos</span><span>{time(data.timeline[data.timeline.length - 1].at)}</span></div>}
        </section>
        <section className="settings-panel"><h2>Participación por agrupación</h2><p className="small-note">Las más votadas de la jornada.</p>
          {data.participation.length ? <ol className="monitor-bars">{data.participation.slice(0, 12).map(g => <li key={g.groupId} title={`${g.apto} apto/no apto · ${g.advanced} jurado · ${g.aguja} aguja`}><span className="monitor-bar-label">{g.name}</span><span className="monitor-bar"><span style={{ width: `${(g.votes / maxGroup) * 100}%` }} /></span><strong>{n(g.votes)}</strong></li>)}</ol> : <p className="monitor-empty">Sin votos en esta jornada.</p>}
        </section>
        <section className="settings-panel"><h2>Estado de los servicios</h2><ul className="monitor-services">
          <li className={data.services.database.ok ? 'is-ok' : 'is-bad'}>{data.services.database.ok ? <CheckCircle2 size={18} aria-hidden="true" /> : <CircleAlert size={18} aria-hidden="true" />}<span>Base de datos</span><strong>{data.services.database.ok ? `${data.services.database.latencyMs} ms` : 'Sin respuesta'}</strong></li>
          <li className={data.services.errorsLastHour < 3 ? 'is-ok' : 'is-bad'}>{data.services.errorsLastHour < 3 ? <CheckCircle2 size={18} aria-hidden="true" /> : <CircleAlert size={18} aria-hidden="true" />}<span>Errores en la última hora</span><strong>{data.services.errorsLastHour}</strong></li>
          <li className={data.services.push.configured ? 'is-ok' : 'is-warn'}>{data.services.push.configured ? <CheckCircle2 size={18} aria-hidden="true" /> : <AlertTriangle size={18} aria-hidden="true" />}<span>Avisos push</span><strong>{data.services.push.configured ? data.services.push.queued ? `${data.services.push.queued} enviándose` : 'Listos' : 'Sin claves'}</strong></li>
          <li className={data.backup && data.generatedAt - data.backup.at < 86400000 ? 'is-ok' : 'is-warn'}><Database size={18} aria-hidden="true" /><span>Última copia</span><strong>{data.backup ? dateTime(data.backup.at) : 'Ninguna'}</strong></li>
        </ul>
          <h3 className="monitor-subtitle">Consumo de infraestructura</h3>
          <dl className="monitor-usage">{data.usage.sizeBytes != null && <div><dt>Tamaño de la base de datos</dt><dd>{(data.usage.sizeBytes / 1048576).toFixed(1)} MB</dd></div>}{Object.entries(data.usage.tables).map(([t, v]) => <div key={t}><dt>{tableNames[t] || t}</dt><dd>{n(v)} filas</dd></div>)}</dl>
          <a className="action-button action-white mt-4" href="/api/admin/backup" download onClick={() => setTimeout(() => { void load(); }, 2500)}><DownloadCloud size={18} aria-hidden="true" />Descargar copia de seguridad</a>
          <p className="small-note mt-2">Incluye programación, resultados, pronósticos y votos. No incluye emails ni contraseñas.</p>
        </section>
        <section className="settings-panel"><h2>Errores recientes</h2>{data.errors.length ? <ul className="monitor-errors">{data.errors.map((e, i) => <li key={i}><time>{dateTime(e.created_at)}</time><code>{e.path}</code><span>{e.detail || e.code}</span></li>)}</ul> : <p className="monitor-empty">Ningún error registrado. 🎉</p>}</section>
      </div>
      <IncidentLog data={data} reload={load} />
    </>}
  </div>;
}
const tableNames: Record<string, string> = { users: 'Cuentas', votes: 'Votos', auth_sessions: 'Sesiones abiertas', push_subscriptions: 'Suscripciones a avisos', presence: 'Visitantes recientes', error_log: 'Errores guardados', admin_audit: 'Acciones de administración', integration_events: 'Eventos de integración' };

function IncidentLog({ data, reload }: { data: Monitor; reload: () => Promise<void> }) {
  const { state } = useApp(); const [form, setForm] = useState({ title: '', detail: '', severity: 'warning', sessionId: '' }); const [busy, setBusy] = useState(false); const [message, setMessage] = useState(''); const [filter, setFilter] = useState('all');
  const create = async () => { setBusy(true); setMessage(''); try { await api('/api/admin/incidents', 'POST', { ...form, sessionId: form.sessionId || undefined }); setForm({ ...form, title: '', detail: '' }); await reload(); } catch (err) { setMessage((err as Error).message); } finally { setBusy(false); } };
  const resolve = async (id: string, status: 'resolved' | 'open') => { try { await api('/api/admin/incidents', 'PATCH', { id, status }); await reload(); } catch (err) { setMessage((err as Error).message); } };
  const entries = data.log.filter(e => filter === 'all' || e.type === filter);
  const typeLabels: Record<string, string> = { incident: 'Incidencia', admin: 'Administración', live: 'Directo', push: 'Aviso' };
  return <section className="settings-panel monitor-log" aria-labelledby="log-title">
    <div className="panel-heading"><h2 id="log-title">Registro de la jornada</h2><select aria-label="Filtrar registro" value={filter} onChange={e => setFilter(e.target.value)}><option value="all">Todo</option><option value="incident">Incidencias</option><option value="live">Directo</option><option value="admin">Administración</option><option value="push">Avisos</option></select></div>
    <form className="monitor-incident-form" onSubmit={e => { e.preventDefault(); void create(); }}>
      <input required maxLength={140} placeholder="Anota una incidencia: «Retraso de 15 minutos en el Falla»" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} aria-label="Título de la incidencia" />
      <select value={form.severity} onChange={e => setForm({ ...form, severity: e.target.value })} aria-label="Gravedad"><option value="info">Nota</option><option value="warning">Aviso</option><option value="critical">Crítica</option></select>
      <select value={form.sessionId} onChange={e => setForm({ ...form, sessionId: e.target.value })} aria-label="Sesión"><option value="">Sin sesión</option>{state.catalog.sessions.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      <button className="action-button action-blue" disabled={busy || !form.title.trim()}><Plus size={17} aria-hidden="true" />Anotar</button>
      <textarea maxLength={1000} rows={2} placeholder="Detalle (opcional)" value={form.detail} onChange={e => setForm({ ...form, detail: e.target.value })} aria-label="Detalle de la incidencia" />
    </form>
    {message && <p className="service-notice" role="status">{message}</p>}
    {entries.length ? <ol className="monitor-timeline-log">{entries.map((e, i) => <li key={`${e.type}-${e.at}-${i}`} className={`is-${e.type} ${e.severity ? `sev-${e.severity}` : ''} ${e.status === 'resolved' ? 'is-resolved' : ''}`}>
      <time>{time(e.at)}</time><span className="monitor-tag">{typeLabels[e.type]}{e.automatic ? ' · auto' : ''}</span>
      <div><strong>{e.title}</strong>{e.detail && <span>{e.detail}</span>}{e.actor && <small>por {e.actor}</small>}</div>
      {e.type === 'incident' && e.id && <button className="text-link" onClick={() => { void resolve(e.id!, e.status === 'resolved' ? 'open' : 'resolved'); }}>{e.status === 'resolved' ? 'Reabrir' : 'Resolver'}</button>}
    </li>)}</ol> : <p className="monitor-empty">Nada registrado en esta jornada.</p>}
  </section>;
}

/** Envío manual de avisos push (por ejemplo, «ya está la clasificación»). Siempre pide confirmación. */
export function PushAdmin() {
  const [kind, setKind] = useState<string>('ranking_published'); const [title, setTitle] = useState(''); const [body, setBody] = useState(''); const [url, setUrl] = useState('/#rankings'); const [busy, setBusy] = useState(false); const [message, setMessage] = useState('');
  const send = async () => {
    if (!window.confirm(`¿Enviar ahora este aviso a todas las personas que tienen activado «${pushKinds.find(k => k[0] === kind)?.[1]}»?\n\n${title}\n${body}`)) return;
    setBusy(true); setMessage('');
    try { const r = await api<{ status: string }>('/api/admin/push/send', 'POST', { kind, title, body, url }); setMessage(r.status === 'queued' ? 'Aviso en cola. Se envía en lotes; deja el panel de seguimiento abierto unos segundos para acelerar el envío.' : `Estado: ${r.status}`); setTitle(''); setBody(''); }
    catch (err) { setMessage((err as Error).message); } finally { setBusy(false); }
  };
  return <section className="settings-panel max-w-2xl"><h2>Enviar un aviso</h2><p className="small-note">Los avisos del directo (comienza la sesión, agrupación en escena, votación abierta, favoritas) se envían solos desde el panel del directo, una sola vez cada uno. Usa esto para el resto.</p>
    <div className="form-stack">
      <label>Tipo de aviso<select value={kind} onChange={e => setKind(e.target.value)}>{pushKinds.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label>Título<input maxLength={80} value={title} onChange={e => setTitle(e.target.value)} placeholder="Ya está la clasificación de la noche" /></label>
      <label>Texto<textarea maxLength={180} rows={3} value={body} onChange={e => setBody(e.target.value)} placeholder="Mira cómo ha votado el público en VotaCOAC." /></label>
      <label>Al pulsar el aviso, abrir<select value={url} onChange={e => setUrl(e.target.value)}><option value="/">Portada</option><option value="/#rankings">Clasificaciones</option><option value="/#pronosticos">Pronósticos</option><option value="/#funciones">Agrupaciones</option></select></label>
      <button className="action-button action-blue" disabled={busy || !title.trim()} onClick={() => { void send(); }}><Send size={17} aria-hidden="true" />{busy ? 'Enviando…' : 'Enviar aviso'}</button>
      {message && <p className="service-notice" role="status">{message}</p>}
    </div></section>;
}

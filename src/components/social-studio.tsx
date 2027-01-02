'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, ImageDown, Loader2, Share2 } from 'lucide-react';
import { useApp } from './app-provider';
import { api } from '@/lib/api';
import type { OfficialResult } from '@/lib/competition';
import { categoryDesign, categoryOrder } from '@/lib/design';
import type { GroupCategory } from '@/lib/types';
import { renderDesign, downloadCanvas, shareCanvas, socialFormats, type SocialFormat } from '@/lib/social-render';
import { loadScoreScale, madridTime, socialDesigns, type RepertoireEntry, type SocialContext } from '@/lib/social-designs';
import '@/app/tools.css';

const phases = [['preliminares', 'Preliminares'], ['cuartos', 'Cuartos de final'], ['semifinales', 'Semifinales'], ['final', 'Gran Final']] as const;

/** Estudio de diseños para redes: elige plantilla, formato y datos; descarga con una pulsación. Nunca publica nada por sí mismo. */
export function SocialStudio() {
  const { state } = useApp();
  const sessions = state.catalog.sessions;
  const [designId, setDesignId] = useState(socialDesigns[0].id);
  const [format, setFormat] = useState<SocialFormat>('post');
  const [sessionId, setSessionId] = useState(() => todaySession(sessions) ?? sessions[0]?.id ?? '');
  const [performanceId, setPerformanceId] = useState('');
  const [category, setCategory] = useState<GroupCategory | 'Todas'>('Todas');
  const [phase, setPhase] = useState('preliminares');
  const [official, setOfficial] = useState<OfficialResult[]>([]);
  const [repertoire, setRepertoire] = useState<RepertoireEntry[]>([]);
  const [preview, setPreview] = useState(''); const [busy, setBusy] = useState(''); const [message, setMessage] = useState(''); const [copied, setCopied] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null); const [scaleReady, setScaleReady] = useState(false);
  useEffect(() => { void loadScoreScale().finally(() => setScaleReady(true)); }, []);

  useEffect(() => {
    void api<{ sections: RepertoireEntry[]; officialResults: OfficialResult[] }>('/api/admin/social/data').then(d => { setRepertoire(d.sections); setOfficial(d.officialResults); }).catch(error => setMessage(`No se han podido cargar los repertorios ni el fallo oficial: ${(error as Error).message}`));
  }, []);
  const session = sessions.find(s => s.id === sessionId);
  const sessionPerformances = useMemo(() => (session?.performances ?? []).map((p, i) => ({ ...p, index: i, group: state.catalog.groups.find(g => g.id === p.groupId) })), [session, state.catalog.groups]);
  useEffect(() => { if (!sessionPerformances.some(p => p.id === performanceId)) setPerformanceId(currentPerformance(sessionPerformances) ?? sessionPerformances[0]?.id ?? ''); }, [sessionPerformances, performanceId]);
  useEffect(() => { if (session?.phase) setPhase(session.phase); }, [session?.phase]);

  const design = socialDesigns.find(d => d.id === designId)!;
  const ctx: SocialContext = { state, sessionId, performanceId, category, phase, official, repertoire };
  const built = useMemo(() => { try { return design.build(ctx); } catch (error) { console.error(error); return null; } },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [design, state, sessionId, performanceId, category, phase, official, repertoire, scaleReady]);

  useEffect(() => {
    let cancelled = false; if (!built || !scaleReady) return;
    void renderDesign(built.spec, format).then(canvas => { if (cancelled) return; canvasRef.current = canvas; setPreview(canvas.toDataURL('image/png')); }).catch(error => setMessage((error as Error).message));
    return () => { cancelled = true; };
  }, [built, format, scaleReady]);

  const filename = (f: SocialFormat) => `votacoac-${built?.filename ?? design.id}-${socialFormats[f].hint.replace(/\s/g, '')}.png`.replace('×', 'x');
  const run = async (label: string, task: () => Promise<void>) => { setBusy(label); setMessage(''); try { await task(); } catch (error) { setMessage((error as Error).message); } finally { setBusy(''); } };
  const download = () => run('download', async () => { if (canvasRef.current) await downloadCanvas(canvasRef.current, filename(format)); });
  const downloadAll = () => run('all', async () => { for (const f of Object.keys(socialFormats) as SocialFormat[]) { const canvas = await renderDesign(built!.spec, f); await downloadCanvas(canvas, filename(f)); await new Promise(r => setTimeout(r, 350)); } });
  const share = () => run('share', async () => { if (canvasRef.current) { const result = await shareCanvas(canvasRef.current, filename(format), built?.caption); if (result === 'downloaded') setMessage('Tu navegador no permite compartir archivos: se ha descargado la imagen.'); } });
  const copy = async () => { if (!built?.caption) return; try { await navigator.clipboard.writeText(built.caption); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setMessage('No se ha podido copiar. Selecciona el texto y cópialo a mano.'); } };

  return <section className="social-studio" aria-labelledby="social-title">
    <div className="settings-panel">
      <div className="panel-heading"><div><span className="mini-label">Contenido para redes</span><h2 id="social-title">Diseños listos para publicar</h2></div><span>Nada se publica solo: tú descargas y decides.</span></div>
      <div className="social-picker" role="radiogroup" aria-label="Plantilla">{socialDesigns.map(d => <button key={d.id} role="radio" aria-checked={d.id === designId} className={d.id === designId ? 'is-active' : ''} onClick={() => setDesignId(d.id)}><strong>{d.name}</strong><span>{d.description}</span></button>)}</div>
      <div className="social-controls form-stack">
        <div className="social-formats" role="radiogroup" aria-label="Formato">{(Object.keys(socialFormats) as SocialFormat[]).map(f => <button key={f} role="radio" aria-checked={f === format} className={f === format ? 'is-active' : ''} onClick={() => setFormat(f)}><strong>{socialFormats[f].label}</strong><small>{socialFormats[f].hint}</small></button>)}</div>
        {(design.needs.includes('session') || design.needs.includes('performance')) && <label>Sesión<select value={sessionId} onChange={e => setSessionId(e.target.value)}>{sessions.length ? sessions.map(s => <option key={s.id} value={s.id}>{s.name} · {s.date}</option>) : <option value="">No hay sesiones publicadas</option>}</select></label>}
        {design.needs.includes('performance') && <label>Actuación<select value={performanceId} onChange={e => setPerformanceId(e.target.value)}>{sessionPerformances.map(p => <option key={p.id} value={p.id}>{p.index + 1}. {p.group?.name ?? 'Agrupación eliminada'} · {madridTime(p.actTime)}</option>)}</select></label>}
        {design.needs.includes('category') && <label>Modalidad<select value={category} onChange={e => setCategory(e.target.value as GroupCategory | 'Todas')}><option value="Todas">Todas las modalidades</option>{categoryOrder.map(c => <option key={c} value={c}>{categoryDesign[c].plural}</option>)}</select></label>}
        {design.needs.includes('phase') && <label>Fase<select value={phase} onChange={e => setPhase(e.target.value)}>{phases.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>}
      </div>
    </div>
    <div className="social-output">
      <figure className={`social-preview is-${format}`}>{preview ? <img src={preview} alt={`Vista previa: ${design.name}, formato ${socialFormats[format].label}`} /> : <span><Loader2 className="animate-spin" aria-hidden="true" /> Generando…</span>}</figure>
      <div className="social-actions">
        <button className="action-button action-blue" disabled={!preview || !!busy} onClick={() => { void download(); }}><Download size={18} aria-hidden="true" />{busy === 'download' ? 'Descargando…' : `Descargar ${socialFormats[format].hint}`}</button>
        <button className="action-button action-white" disabled={!preview || !!busy} onClick={() => { void share(); }}><Share2 size={18} aria-hidden="true" />Compartir desde el móvil</button>
        <button className="action-button action-white" disabled={!built || !!busy} onClick={() => { void downloadAll(); }}><ImageDown size={18} aria-hidden="true" />{busy === 'all' ? 'Generando…' : 'Los tres formatos'}</button>
      </div>
      {message && <p className="service-notice" role="status">{message}</p>}
      <div className="social-caption"><div className="panel-heading"><h3>Texto sugerido</h3><button className="text-link" disabled={!built?.caption} onClick={() => { void copy(); }}>{copied ? <><Check size={16} aria-hidden="true" />Copiado</> : <><Copy size={16} aria-hidden="true" />Copiar texto</>}</button></div>
        <textarea readOnly value={built?.caption || 'Este diseño todavía no tiene datos suficientes para proponer un texto.'} rows={9} aria-label="Texto sugerido para la publicación" /></div>
    </div>
  </section>;
}

function todaySession(sessions: { id: string; performances: { actTime: string }[] }[]) {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
  return sessions.find(s => s.performances.some(p => new Date(p.actTime).toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }) === today))?.id;
}
function currentPerformance(list: { id: string; actTime: string }[]) {
  const now = Date.now(); const started = list.filter(p => Date.parse(p.actTime) <= now); return started[started.length - 1]?.id;
}

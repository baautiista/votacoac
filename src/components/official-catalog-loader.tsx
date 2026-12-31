'use client';
import { useState } from 'react';
import { CalendarCheck } from 'lucide-react';
import { useApp } from './app-provider';
import { api } from '@/lib/api';

interface Withdrawn { id: string; name: string; category: string; total: number; references: { votes: number; favorites: number; predictions: number; forecasts: number; support: number } }
interface Preview {
  upToDate: boolean; groups: number; sessions: number; sessionsChanged: boolean; referencedWithdrawn: boolean;
  withdrawn: Withdrawn[]; renamed: { id: string; from: string; to: string }[]; recategorized: { id: string; name: string; from: string; to: string }[];
  authors: { id: string; name: string }[]; added: { id: string; name: string }[];
}
const refLabel = (r: Withdrawn['references']) => [[r.votes, 'votos'], [r.favorites, 'favoritas'], [r.predictions, 'selecciones'], [r.forecasts, 'pronósticos'], [r.support, 'apoyos del termómetro']].filter(([n]) => Number(n) > 0).map(([n, l]) => `${n} ${l}`).join(', ');

// One-tap load of the official COAC 2027 catalogue shipped with this version, with a preview before confirming.
export function OfficialCatalogLoader({ disabled }: { disabled?: boolean }) {
  const { mutate } = useApp();
  const [preview, setPreview] = useState<Preview | null>(null); const [busy, setBusy] = useState(false); const [message, setMessage] = useState(''); const [ack, setAck] = useState(false);
  const check = async () => { setBusy(true); setMessage(''); setAck(false); try { const p = await api<Preview>('/api/admin/catalog/official'); setPreview(p); if (p.upToDate) setMessage('El calendario oficial ya está cargado. No hay cambios.'); } catch (err) { setMessage((err as Error).message); } finally { setBusy(false); } };
  const load = async () => { if (!preview) return; setBusy(true); setMessage(''); try { await mutate('/api/admin/catalog/official', 'POST', { confirmed: true, acknowledgeReferences: ack }); setPreview(null); setMessage('Calendario oficial cargado. Los cambios ya son públicos.'); } catch (err) { setMessage((err as Error).message); } finally { setBusy(false); } };
  return <section className="settings-panel">
    <h2>Calendario oficial COAC 2027</h2>
    <p className="small-note mb-4">Carga las agrupaciones, nombres, autorías y orden de preliminares del sorteo oficial incluidos en esta versión. Se conservan las fotos, los datos editados aquí, las sesiones de fases posteriores y el estado de las votaciones. No se borra ningún voto ni dato de usuarios.</p>
    {!preview || preview.upToDate ? <button className="action-button action-blue" disabled={busy || disabled} onClick={check}><CalendarCheck size={18} />{busy ? 'Comprobando…' : 'Cargar el calendario oficial incluido en esta versión'}</button> : <div className="form-stack">
      <ul className="small-note" style={{ listStyle: 'disc', paddingLeft: 20 }}>
        <li>Quedarán {preview.groups} agrupaciones y {preview.sessions} sesiones{preview.sessionsChanged ? ' (cambia el orden o las sesiones)' : ''}.</li>
        {preview.withdrawn.length > 0 && <li>Se retiran {preview.withdrawn.length}: {preview.withdrawn.map(w => w.name).join(', ')}.</li>}
        {preview.added.length > 0 && <li>Se añaden {preview.added.length}: {preview.added.map(a => a.name).join(', ')}.</li>}
        {preview.renamed.length > 0 && <li>Se corrigen {preview.renamed.length} nombres{preview.renamed.length <= 6 ? `: ${preview.renamed.map(r => `${r.from} → ${r.to}`).join('; ')}` : ''}.</li>}
        {preview.recategorized.length > 0 && <li>Cambian de modalidad: {preview.recategorized.map(r => `${r.name} (${r.from} → ${r.to})`).join('; ')}.</li>}
        {preview.authors.length > 0 && <li>Se completan o corrigen {preview.authors.length} autorías.</li>}
      </ul>
      {preview.referencedWithdrawn && <div className="small-note danger-text"><p><strong>Hay datos de usuarios que apuntan a agrupaciones retiradas.</strong> No se borrarán, pero esas agrupaciones dejarán de mostrarse.</p><ul style={{ listStyle: 'disc', paddingLeft: 20 }}>{preview.withdrawn.filter(w => w.total > 0).map(w => <li key={w.id}>{w.name}: {refLabel(w.references)}</li>)}</ul><label className="mt-2" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} />Entendido, cargar igualmente</label></div>}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <button className="action-button action-blue" disabled={busy || (preview.referencedWithdrawn && !ack)} onClick={load}>{busy ? 'Cargando…' : 'Confirmar y publicar'}</button>
        <button className="action-button action-white" disabled={busy} onClick={() => setPreview(null)}>Cancelar</button>
      </div>
    </div>}
    {message && <p className="small-note mt-3" role="status">{message}</p>}
  </section>;
}

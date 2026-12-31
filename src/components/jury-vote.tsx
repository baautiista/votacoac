'use client';
import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, Check, Loader2, Minus, Plus, RotateCcw } from 'lucide-react';
import type { Group, GroupCategory } from '@/lib/types';
import { advancedVotingWithAutoCalculation, JURY_MAX, juryCoefficients, type AdvancedVotingInput } from '@/ai/flows/advanced-voting-auto-calculation';

type Key = Exclude<keyof AdvancedVotingInput, 'groupType'>;
type Values = Record<Key, number>;
interface Part { key: Key; label: string; max: number }
interface Section { title: string; parts: Part[] }
const ten = (key: Key, label: string): Part => ({ key, label, max: 10 });

/** Apartados del repertorio de cada modalidad. Los nombres de campo se conservan para no alterar votos ni clasificaciones. */
export function juryLayout(category: GroupCategory): Section[] {
  const closing: Section = { title: 'Tipo e impresión', parts: [{ key: 'tipo', label: 'Tipo', max: 8 }, { key: 'impresionGeneral', label: 'Impresión general', max: 4 }] };
  if (category === 'Cuarteto') return [
    { title: 'Parodia', parts: [ten('presentation', 'Parodia')] },
    { title: 'Cuplés', parts: [ten('cuples1', 'Cuplé 1º'), ten('cuples2', 'Cuplé 2º')] },
    { title: 'Estribillos', parts: [ten('estribillos1', 'Estribillo 1º'), ten('estribillos2', 'Estribillo 2º')] },
    { title: 'Tema libre', parts: [ten('popurri', 'Tema libre')] }, closing,
  ];
  const song = category === 'Coro' ? 'Tango' : 'Pasodoble';
  return [
    { title: 'Presentación', parts: [ten('presentation', 'Presentación')] },
    { title: category === 'Coro' ? 'Tangos' : 'Pasodobles', parts: [ten('pasodobles1', `${song} 1º`), ten('pasodobles2', `${song} 2º`)] },
    { title: 'Cuplés', parts: [ten('cuples1', 'Cuplé 1º'), ten('cuples2', 'Cuplé 2º')] },
    { title: 'Estribillos', parts: [ten('estribillos1', 'Estribillo 1º'), ten('estribillos2', 'Estribillo 2º')] },
    { title: 'Popurrí', parts: [ten('popurri', 'Popurrí')] }, closing,
  ];
}
const blank: Values = { presentation: 5, pasodobles1: 5, pasodobles2: 5, cuples1: 5, cuples2: 5, estribillos1: 5, estribillos2: 5, popurri: 5, tipo: 4, impresionGeneral: 2 };
const draftKey = (performanceId: string) => `votacoac:jurado:${performanceId}`;
const clamp = (v: unknown, max: number) => Math.min(max, Math.max(0, Math.round(Number(v) || 0)));
function sanitize(input: Partial<Values> | null | undefined, category: GroupCategory): Values {
  const values = { ...blank };
  for (const section of juryLayout(category)) for (const part of section.parts) if (input && input[part.key] != null) values[part.key] = clamp(input[part.key], part.max);
  if (category === 'Cuarteto') { values.pasodobles1 = 0; values.pasodobles2 = 0; }
  return values;
}

const weightOf = (key: Key, category: GroupCategory) => key === 'tipo' || key === 'impresionGeneral' ? 0.5 : juryCoefficients[category][key.replace(/[12]$/, '') as keyof typeof juryCoefficients['Coro']] ?? 0;
function Stepper({ part, value, onChange, disabled, category }: { part: Part; value: number; onChange: (v: number) => void; disabled?: boolean; category: GroupCategory }) {
  const id = `jury-${part.key}`; const worth = Math.round(part.max * weightOf(part.key, category) * 10) / 10;
  return <div className="jury-row">
    <div className="jury-row-head"><label htmlFor={id}>{part.label}<small>hasta {worth.toLocaleString('es-ES')} pts</small></label><motion.output key={value} initial={{ scale: 0.8 }} animate={{ scale: 1 }} htmlFor={id} aria-live="polite">{value}<small>/{part.max}</small></motion.output></div>
    <div className="jury-row-controls">
      <button type="button" className="jury-step" aria-label={`Bajar ${part.label}`} disabled={disabled || value <= 0} onClick={() => onChange(value - 1)}><Minus size={20} /></button>
      <input id={id} type="range" min={0} max={part.max} step={1} value={value} disabled={disabled} onChange={e => onChange(Number(e.target.value))} style={{ ['--fill' as string]: `${value / part.max * 100}%` }} />
      <button type="button" className="jury-step" aria-label={`Subir ${part.label}`} disabled={disabled || value >= part.max} onClick={() => onChange(value + 1)}><Plus size={20} /></button>
    </div>
  </div>;
}

export function JuryVote({ group, performanceId, previous, canSubmit, onSubmit, onCancel }: { group: Group; performanceId: string; previous?: Record<string, number> | null; canSubmit: boolean; onSubmit: (details: Values) => Promise<boolean>; onCancel?: () => void }) {
  const layout = useMemo(() => juryLayout(group.category), [group.category]);
  const [values, setValues] = useState<Values>(() => sanitize(previous as Partial<Values>, group.category));
  const [restored, setRestored] = useState(false); const [step, setStep] = useState<'edit' | 'summary'>('edit'); const [total, setTotal] = useState<number | null>(null); const [busy, setBusy] = useState(false);
  const max = JURY_MAX;
  // Borrador: se recupera si se cierra la página o se pierde la conexión.
  useEffect(() => {
    try { const saved = JSON.parse(localStorage.getItem(draftKey(performanceId)) || 'null'); if (saved?.values) { setValues(sanitize(saved.values, group.category)); setRestored(true); } } catch { /* sin almacenamiento */ }
  }, [performanceId, group.category]);
  useEffect(() => { let alive = true; void advancedVotingWithAutoCalculation({ groupType: group.category, ...values }).then(r => { if (alive) setTotal(r.finalScore); }); return () => { alive = false; }; }, [values, group.category]);
  const change = (key: Key, value: number, partMax: number) => { const next = { ...values, [key]: clamp(value, partMax) }; setValues(next); try { localStorage.setItem(draftKey(performanceId), JSON.stringify({ values: next, at: Date.now() })); } catch { /* sin almacenamiento */ } };
  const reset = () => { setValues(sanitize(previous as Partial<Values>, group.category)); setRestored(false); try { localStorage.removeItem(draftKey(performanceId)); } catch { /* */ } };
  const send = async () => { setBusy(true); try { if (await onSubmit(values)) { try { localStorage.removeItem(draftKey(performanceId)); } catch { /* */ } } } finally { setBusy(false); } };
  const totalBox = <div className="jury-total" aria-live="polite"><span>Total</span><strong>{total === null ? '—' : total.toFixed(2)}</strong><small>de {max}</small><i style={{ width: `${(total || 0) / max * 100}%` }} aria-hidden="true" /></div>;

  if (step === 'summary') return <div className="jury-vote">
    <h3 className="jury-title">Revisa antes de enviar</h3>
    <dl className="jury-summary">{layout.flatMap(s => s.parts).map(p => <div key={p.key}><dt>{p.label}</dt><dd>{values[p.key]}<small>/{p.max}</small></dd></div>)}</dl>
    {totalBox}
    <p className="jury-hint">{previous ? 'Sustituirá tu puntuación anterior.' : 'Podrás corregirla mientras la votación siga abierta.'}</p>
    <button className="action-button action-navy jury-send" disabled={busy || !canSubmit} onClick={() => { void send(); }}>{busy ? <><Loader2 size={18} className="animate-spin" />Guardando en el servidor…</> : canSubmit ? <><Check size={18} />{previous ? 'Guardar corrección' : 'Enviar mi puntuación'}</> : 'Votación cerrada'}</button>
    <button className="text-link jury-back" onClick={() => setStep('edit')} disabled={busy}><ArrowLeft size={14} />Volver a ajustar</button>
  </div>;

  return <div className="jury-vote">
    {restored && <p className="jury-restored" role="status">Hemos recuperado tu borrador. <button onClick={reset}><RotateCcw size={13} />Empezar de nuevo</button></p>}
    <div className="jury-sections">{layout.map(section => <fieldset key={section.title} className="jury-section"><legend>{section.title}</legend>{section.parts.map(part => <Stepper key={part.key} category={group.category} part={part} value={values[part.key]} onChange={v => change(part.key, v, part.max)} disabled={busy} />)}</fieldset>)}</div>
    <div className="jury-footer">{totalBox}<button className="action-button action-navy" onClick={() => setStep('summary')}>Ver resumen</button>{onCancel && <button className="text-link" onClick={onCancel}>Cancelar</button>}</div>
  </div>;
}

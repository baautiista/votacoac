'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, PartyPopper, RotateCcw, Sparkles, X } from 'lucide-react';
import { useApp } from './app-provider';
import { StoryShareButton } from './story-share';
import { CountUp } from './motion';
import { buildWrapped, type WrappedSummary } from '@/lib/wrapped';
import { loadScoreScale, outOfTen } from '@/lib/social-designs';
import { categoryDesign } from '@/lib/design';
import { stageOf } from '@/lib/stage';
import type { ActiveView } from '@/lib/types';
import './wrapped-view.css';

const SLIDE_MS = 5200;
const one = (n: number) => n.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const dayLabel = (ms: number) => new Date(ms).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long' });

/** Tarjeta de Mi Carnaval que abre el Wrapped. Sin votos, explica cuándo estará listo. */
export function WrappedBanner({ onNavigate }: { onNavigate: (view: ActiveView) => void }) {
  const { state } = useApp(); const [open, setOpen] = useState(false); const [scaleReady, setScaleReady] = useState(false);
  useEffect(() => { let alive = true; loadScoreScale().then(() => { if (alive) setScaleReady(true); }).catch(() => { if (alive) setScaleReady(true); }); return () => { alive = false; }; }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const summary = useMemo(() => buildWrapped(state.personal.votes, outOfTen), [state.personal.votes, scaleReady]);
  const year = state.catalog.edition.name.match(/\d{4}/)?.[0] ?? '2027';
  const before = stageOf(state.competition?.config) === 'antes';
  if (!summary.total) return <section className="wrapped-banner is-empty" aria-labelledby="wrapped-title">
    <span className="wrapped-banner-icon" aria-hidden="true"><Sparkles size={22} /></span>
    <div><h2 id="wrapped-title">Tu Carnaval Wrapped {year} se está cocinando</h2><p>{before ? 'Cuando empiece el concurso, cada voto que des irá llenando tu resumen: tus favoritas, tus notas y tu forma de vivir el COAC.' : 'Todavía no has votado. Con tu primer voto empieza tu resumen: tus favoritas, tus notas y tu forma de vivir el COAC.'}</p></div>
    {!before && <button className="action-button action-white" onClick={() => onNavigate('directo')}>Ir a votar <ArrowRight size={17} aria-hidden="true" /></button>}
  </section>;
  return <>
    <motion.section className="wrapped-banner" aria-labelledby="wrapped-title" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}>
      <span className="wrapped-banner-icon" aria-hidden="true"><PartyPopper size={24} /></span>
      <div><h2 id="wrapped-title">¡Tu Carnaval Wrapped {year} está aquí!</h2><p>Descubre tus agrupaciones y tus momentos favoritos de este concurso, con {summary.total === 1 ? 'tu voto' : `tus ${summary.total.toLocaleString('es-ES')} votos`}.</p></div>
      <button className="action-button action-white" onClick={() => setOpen(true)}>Descubrir mi Wrapped <ArrowRight size={17} aria-hidden="true" /></button>
    </motion.section>
    {open && <WrappedStory summary={summary} year={year} onClose={() => setOpen(false)} />}
  </>;
}

type Slide = { id: string; tone: string; render: () => React.ReactNode };

function WrappedStory({ summary: w, year, onClose }: { summary: WrappedSummary; year: string; onClose: () => void }) {
  const { state } = useApp(); const reduce = useReducedMotion();
  const handle = state.competition?.personal.handle; const who = handle ? `@${handle}` : state.user?.name.split(' ')[0] ?? '';
  const [index, setIndex] = useState(0); const [paused, setPaused] = useState(false);
  const slides = useMemo<Slide[]>(() => {
    const list: Slide[] = [
      { id: 'intro', tone: 'blue', render: () => <><span className="wrapped-kicker">Carnaval Wrapped {year}</span><h2 className="wrapped-display">{who ? <>{who},<br /></> : null}este ha sido tu COAC.</h2>{w.firstVote && w.lastVote && <p>Del {dayLabel(w.firstVote)} al {dayLabel(w.lastVote)}.</p>}</> },
      { id: 'total', tone: 'pink', render: () => <><span className="wrapped-kicker">Tu voz en el Falla</span><strong className="wrapped-number"><CountUp value={w.total} /></strong><h2>{w.total === 1 ? 'voto emitido' : 'votos emitidos'}</h2><p>A {w.groups} {w.groups === 1 ? 'agrupación' : 'agrupaciones'}{w.days > 1 ? ` en ${w.days} noches distintas` : ''}.</p></> },
    ];
    if (w.favoriteCategory) { const fav = w.favoriteCategory; const max = Math.max(...w.byCategory.map(c => c.count)); list.push({ id: 'category', tone: fav.category, render: () => <><span className="wrapped-kicker">Tu modalidad</span><h2 className="wrapped-display">{categoryDesign[fav.category].plural}</h2><p>{categoryDesign[fav.category].caption}. Valoraste {fav.count} {fav.count === 1 ? 'agrupación' : 'agrupaciones'} de esta modalidad.</p><ul className="wrapped-bars">{w.byCategory.map((c, i) => <li key={c.category}><span>{categoryDesign[c.category].plural}</span><motion.i style={{ background: c.category === fav.category ? '#fff' : categoryDesign[c.category].color }} initial={{ width: reduce ? `${(c.count / max) * 100}%` : 0 }} animate={{ width: `${(c.count / max) * 100}%` }} transition={{ duration: 0.8, delay: 0.25 + i * 0.12, ease: [0.22, 1, 0.36, 1] }} /><b>{c.count}</b></li>)}</ul></> }); }
    if (w.aptoRate !== null) list.push({ id: 'verdict', tone: 'green', render: () => <><span className="wrapped-kicker">Tu veredicto rápido</span><div className="wrapped-split"><div><strong className="wrapped-number"><CountUp value={w.aptos} /></strong><span>{w.aptos === 1 ? 'apto' : 'aptos'}</span></div><div><strong className="wrapped-number"><CountUp value={w.noAptos} /></strong><span>{w.noAptos === 1 ? 'no apto' : 'no aptos'}</span></div></div><p>El {w.aptoRate}% de las agrupaciones que juzgaste merecían pasar para ti.</p></> });
    if (w.top.length) list.push({ id: 'top', tone: 'yellow', render: () => <><span className="wrapped-kicker">Tu podio como jurado</span><h2>Las que más te llegaron</h2><ol className="wrapped-top">{w.top.map((p, i) => <motion.li key={p.name} initial={reduce ? false : { opacity: 0, x: -18 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.2 + i * 0.15, duration: 0.45 }}><b>{i + 1}</b><span><strong>{p.name}</strong><small>{p.category}</small></span><em>{one(p.value)}</em></motion.li>)}</ol>{w.strictest && w.strictest.name !== w.top[0]?.name && <p>Tu nota más dura: {one(w.strictest.value)} a «{w.strictest.name}».</p>}</> });
    if (w.needle) { const needle = w.needle; list.push({ id: 'needle', tone: 'orange', render: () => <><span className="wrapped-kicker">Tu Aguja de Oro</span><h2 className="wrapped-display">{needle.name}</h2><p>El tipo que más te enamoró: le diste un {needle.value} sobre 10.</p></> }); }
    list.push({ id: 'persona', tone: 'blue', render: () => <><span className="wrapped-kicker">Tu forma de vivir el COAC</span><h2 className="wrapped-display">{w.persona.title}</h2><p>{w.persona.text}</p><div className="wrapped-final" onClick={e => e.stopPropagation()}><StoryShareButton kind="wrapped" label="Compartir mi Wrapped" /><button className="action-button wrapped-ghost" onClick={() => setIndex(0)}><RotateCcw size={16} aria-hidden="true" /> Ver de nuevo</button></div><small className="wrapped-note">Hecho solo con tus votos en VotaCOAC. No es el fallo oficial del jurado.</small></> });
    return list;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w, who, year, reduce]);
  const last = index === slides.length - 1;
  const go = useCallback((step: number) => setIndex(i => Math.min(slides.length - 1, Math.max(0, i + step))), [slides.length]);
  useEffect(() => { if (paused || last) return; const t = window.setTimeout(() => go(1), SLIDE_MS); return () => window.clearTimeout(t); }, [index, paused, last, go]);
  useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, [go]);
  const slide = slides[index];
  return <DialogPrimitive.Root open onOpenChange={o => { if (!o) onClose(); }}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="wrapped-overlay" />
      <DialogPrimitive.Content className="wrapped-story" data-tone={slide.tone} aria-describedby={undefined}>
        <DialogPrimitive.Title className="sr-only">Tu Carnaval Wrapped {year}</DialogPrimitive.Title>
        <div className="wrapped-progress" data-paused={paused} aria-hidden="true">{slides.map((s, i) => <span key={s.id}><i key={i === index ? `now-${index}` : s.id} className={i < index || (i === index && last) ? 'is-done' : i === index ? 'is-current' : ''} style={{ animationDuration: `${SLIDE_MS}ms` }} /></span>)}</div>
        <div className="wrapped-top-bar"><img src="/logo-header.png" alt="VotaCOAC" width="96" height="32" /><DialogPrimitive.Close className="wrapped-close" aria-label="Cerrar el Wrapped"><X size={22} /></DialogPrimitive.Close></div>
        <div className="wrapped-stage" onPointerDown={() => setPaused(true)} onPointerUp={() => setPaused(false)} onPointerLeave={() => setPaused(false)}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={slide.id} className="wrapped-slide" initial={reduce ? { opacity: 0 } : { opacity: 0, y: 26, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={reduce ? { opacity: 0 } : { opacity: 0, y: -18 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }} aria-live="polite">
              {slide.render()}
            </motion.div>
          </AnimatePresence>
          <button className="wrapped-tap is-prev" aria-label="Anterior" disabled={index === 0} onClick={() => go(-1)} />
          {!last && <button className="wrapped-tap is-next" aria-label="Siguiente" onClick={() => go(1)} />}
        </div>
        <p className="wrapped-count" aria-hidden="true">{index + 1} / {slides.length}</p>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>;
}

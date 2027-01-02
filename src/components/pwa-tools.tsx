'use client';
import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Bell, BellOff, BellRing, Check, Compass, Download, ExternalLink, Loader2, MoreVertical, PlusSquare, Share, Smartphone } from 'lucide-react';
import { canPromptInstall, captureInstallPrompt, currentSubscription, onInstallChange, platform, promptInstall, pushConfig, readPrefs, registerServiceWorker, savePrefs, sendTest, startPresence, subscribe, unsubscribe, type Prefs, type PushKind } from '@/lib/pwa';
import '@/app/tools.css';

/** Se monta una vez: registra el service worker, guarda la invitación de instalación y envía la presencia anónima. */
export function PwaBoot() {
  useEffect(() => { captureInstallPrompt(); void registerServiceWorker(); return startPresence(); }, []);
  return null;
}

type Platform = ReturnType<typeof platform>;
function usePlatform() { const [p, setP] = useState<Platform | null>(null); useEffect(() => setP(platform()), []); return p; }

/** Explicación visual para instalar VotaCOAC en la pantalla de inicio. */
export function InstallGuide({ compact = false }: { compact?: boolean }) {
  const p = usePlatform(); const [promptable, setPromptable] = useState(false); const [done, setDone] = useState(false);
  useEffect(() => { setPromptable(canPromptInstall()); return onInstallChange(() => setPromptable(canPromptInstall())); }, []);
  if (!p) return null;
  if (p.standalone || done) return <section className="pwa-card is-done"><span className="pwa-icon"><Check aria-hidden="true" /></span><div><h3>VotaCOAC ya está en tu pantalla de inicio</h3><p>Ábrela desde su icono para entrar más rápido y recibir avisos.</p></div></section>;
  const steps = p.inApp
    ? [{ icon: MoreVertical, title: `Toca el menú de ${p.inAppName}`, text: 'Son los tres puntos de la esquina superior derecha.' }, { icon: Compass, title: p.ios ? 'Elige «Abrir en Safari»' : 'Elige «Abrir en el navegador»', text: 'Desde el navegador del móvil podrás instalarla.' }, { icon: PlusSquare, title: 'Añádela a la pantalla de inicio', text: 'Vuelve aquí y sigue los pasos de tu móvil.' }]
    : p.ios
      ? [{ icon: Share, title: 'Toca el botón Compartir', text: p.safari ? 'Es el cuadrado con una flecha hacia arriba, abajo en Safari.' : 'Si no lo ves, abre votacoac.es en Safari.' }, { icon: PlusSquare, title: 'Elige «Añadir a pantalla de inicio»', text: 'Desliza hacia abajo en el menú si no aparece a la vista.' }, { icon: Smartphone, title: 'Pulsa «Añadir»', text: 'Abre VotaCOAC desde el nuevo icono para poder activar los avisos.' }]
      : [{ icon: MoreVertical, title: 'Abre el menú del navegador', text: 'Los tres puntos de la esquina superior derecha.' }, { icon: Download, title: 'Toca «Instalar aplicación»', text: 'En algunos móviles aparece como «Añadir a pantalla de inicio».' }, { icon: Smartphone, title: 'Confirma la instalación', text: 'Tendrás VotaCOAC como una aplicación más.' }];
  return <section className={`pwa-card ${compact ? 'is-compact' : ''}`} aria-labelledby="install-title">
    <div className="pwa-card-head"><span className="pwa-icon"><Smartphone aria-hidden="true" /></span><div><span className="mini-label">Gratis y sin tienda de aplicaciones</span><h3 id="install-title">Lleva VotaCOAC en tu móvil</h3></div></div>
    {p.inApp && <p className="pwa-warning"><ExternalLink size={16} aria-hidden="true" /> Estás dentro de {p.inAppName}. Para instalarla y recibir avisos, ábrela en el navegador.</p>}
    {promptable && !p.inApp ? <button className="action-button action-yellow pwa-install" onClick={() => { void promptInstall().then(ok => ok && setDone(true)); }}><Download size={18} aria-hidden="true" />Instalar VotaCOAC</button>
      : <ol className="pwa-steps">{steps.map((step, i) => <motion.li key={step.title} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08 }}><span className="pwa-step-number">{i + 1}</span><span className="pwa-step-icon"><step.icon size={22} aria-hidden="true" /></span><div><strong>{step.title}</strong><small>{step.text}</small></div></motion.li>)}</ol>}
  </section>;
}

type PushState = 'loading' | 'unsupported' | 'ios-install' | 'server-off' | 'denied' | 'off' | 'on';
/** Preferencias de avisos del dispositivo. Cada persona elige qué quiere recibir. */
export function NotificationSettings() {
  const [state, setState] = useState<PushState>('loading'); const [kinds, setKinds] = useState<PushKind[]>([]); const [prefs, setPrefs] = useState<Prefs>({}); const [busy, setBusy] = useState(false); const [message, setMessage] = useState('');
  useEffect(() => {
    void (async () => {
      const p = platform();
      if (!p.pushSupported) { setState(p.ios && !p.standalone ? 'ios-install' : 'unsupported'); return; }
      try {
        const config = await pushConfig(); setKinds(config.kinds); setPrefs(Object.fromEntries(config.kinds.map(k => [k.id, k.default])));
        if (!config.enabled) { setState('server-off'); return; }
        if (Notification.permission === 'denied') { setState('denied'); return; }
        const sub = await currentSubscription(); if (!sub) { setState('off'); return; }
        const saved = await readPrefs(sub.endpoint); setPrefs(saved.prefs); setState(saved.subscribed ? 'on' : 'off');
      } catch (error) { setMessage((error as Error).message); setState('server-off'); }
    })();
  }, []);
  const act = async (task: () => Promise<void>) => { setBusy(true); setMessage(''); try { await task(); } catch (error) { setMessage((error as Error).message); if (typeof Notification !== 'undefined' && Notification.permission === 'denied') setState('denied'); } finally { setBusy(false); } };
  const toggle = (id: string, value: boolean) => { const next = { ...prefs, [id]: value }; setPrefs(next); if (state === 'on') void act(async () => { await savePrefs(next); }); };
  const intro: Record<PushState, string> = {
    loading: 'Comprobando tu dispositivo…', unsupported: 'Este navegador no admite avisos. Prueba con Chrome, Edge, Firefox o Safari actualizados.',
    'ios-install': 'En iPhone y iPad los avisos solo funcionan con VotaCOAC instalada en la pantalla de inicio (iOS 16.4 o posterior). Instálala y ábrela desde su icono.',
    'server-off': 'Los avisos se activarán muy pronto, antes de que empiece el concurso.', denied: 'Has bloqueado los avisos para esta web. Puedes permitirlos en los ajustes del navegador (icono del candado junto a la dirección).',
    off: 'Te avisamos solo de lo que elijas. Sin spam: como mucho unos pocos avisos por noche.', on: 'Avisos activados en este dispositivo. Cambia lo que quieras recibir cuando quieras.',
  };
  return <section className="pwa-card" aria-labelledby="push-title">
    <div className="pwa-card-head"><span className={`pwa-icon ${state === 'on' ? 'is-on' : ''}`}>{state === 'on' ? <BellRing aria-hidden="true" /> : state === 'denied' || state === 'unsupported' ? <BellOff aria-hidden="true" /> : <Bell aria-hidden="true" />}</span><div><span className="mini-label">Avisos del Carnaval</span><h3 id="push-title">Que no se te escape nada</h3></div></div>
    <p className="pwa-intro">{state === 'loading' ? <><Loader2 size={16} className="animate-spin" aria-hidden="true" /> {intro.loading}</> : intro[state]}</p>
    {(state === 'off' || state === 'on') && <fieldset className="pwa-prefs" disabled={busy}><legend className="sr-only">Qué avisos quieres recibir</legend>{kinds.map(kind => <label key={kind.id} className="pwa-pref"><span>{kind.label}</span><input type="checkbox" role="switch" checked={!!prefs[kind.id]} onChange={e => toggle(kind.id, e.target.checked)} /><span className="pwa-switch" aria-hidden="true" /></label>)}</fieldset>}
    <div className="pwa-actions">
      {state === 'off' && <button className="action-button action-blue" disabled={busy} onClick={() => { void act(async () => { const r = await subscribe(prefs); setPrefs(r.prefs); setState('on'); setMessage('¡Listo! Te avisaremos de lo que has elegido.'); }); }}>{busy ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Bell size={18} aria-hidden="true" />}Activar avisos</button>}
      {state === 'on' && <><button className="action-button action-white" disabled={busy} onClick={() => { void act(async () => { await sendTest(); setMessage('Aviso de prueba enviado. Debería llegarte en unos segundos.'); }); }}><BellRing size={18} aria-hidden="true" />Enviar un aviso de prueba</button><button className="text-link" disabled={busy} onClick={() => { void act(async () => { await unsubscribe(); setState('off'); setMessage('Avisos desactivados en este dispositivo.'); }); }}>Desactivar avisos</button></>}
    </div>
    {message && <p className="pwa-message" role="status">{message}</p>}
  </section>;
}

/** Página «Avisos y app»: instalación y preferencias juntas. */
export function AppSettingsView() {
  return <div className="pwa-view"><div className="page-intro intro-blue"><div><span className="mini-label">Tu VotaCOAC</span><h1>Avisos y aplicación</h1><p>Instala VotaCOAC en tu móvil y elige qué avisos quieres recibir durante el concurso.</p></div></div><div className="pwa-grid"><NotificationSettings /><InstallGuide /></div></div>;
}

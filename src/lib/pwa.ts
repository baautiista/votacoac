// Utilidades de la aplicación instalable (PWA) y de los avisos push en el navegador.
import { api } from './api';

export interface PushKind { id: string; label: string; default: boolean }
export interface PushConfig { enabled: boolean; publicKey: string | null; kinds: PushKind[] }
export type Prefs = Record<string, boolean>;

export function platform() {
  if (typeof navigator === 'undefined') return { ios: false, android: false, standalone: false, inApp: false, inAppName: '', pushSupported: false, safari: false };
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua);
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const inAppName = /Instagram/i.test(ua) ? 'Instagram' : /FBAN|FBAV|FB_IAB/i.test(ua) ? 'Facebook' : /TikTok|musical_ly|BytedanceWebview/i.test(ua) ? 'TikTok' : /Twitter/i.test(ua) ? 'X' : /WhatsApp/i.test(ua) ? 'WhatsApp' : '';
  const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const safari = ios && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua);
  return { ios, android, standalone, inApp: !!inAppName, inAppName, pushSupported, safari };
}

export async function registerServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || process.env.NODE_ENV !== 'production') return null;
  try { return await navigator.serviceWorker.register('/sw.js', { scope: '/' }); } catch { return null; }
}

// --- Instalación: guardamos el evento beforeinstallprompt de Chrome/Android para ofrecer un botón propio.
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let deferred: InstallEvent | null = null; const listeners = new Set<() => void>();
export function captureInstallPrompt() {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); deferred = event as InstallEvent; listeners.forEach(l => l()); });
  window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach(l => l()); });
}
export const canPromptInstall = () => !!deferred;
export function onInstallChange(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export async function promptInstall() { if (!deferred) return false; await deferred.prompt(); const { outcome } = await deferred.userChoice; deferred = null; listeners.forEach(l => l()); return outcome === 'accepted'; }

// --- Avisos push.
let configPromise: Promise<PushConfig> | null = null;
export const pushConfig = () => (configPromise ??= api<PushConfig>('/api/push/config').catch(error => { configPromise = null; throw error; }));
const keyBytes = (base64: string) => { const s = base64.replace(/-/g, '+').replace(/_/g, '/'); const raw = atob(s + '='.repeat((4 - s.length % 4) % 4)); return Uint8Array.from(raw, c => c.charCodeAt(0)); };
async function registration() { const reg = await navigator.serviceWorker.getRegistration('/') || await navigator.serviceWorker.register('/sw.js', { scope: '/' }); await navigator.serviceWorker.ready; return reg; }
export async function currentSubscription() { if (!platform().pushSupported) return null; const reg = await navigator.serviceWorker.getRegistration('/'); return reg ? reg.pushManager.getSubscription() : null; }
export async function readPrefs(endpoint: string) { return api<{ subscribed: boolean; prefs: Prefs }>('/api/push/subscription', 'POST', { endpoint }); }
export async function subscribe(prefs: Prefs) {
  const config = await pushConfig(); if (!config.enabled || !config.publicKey) throw new Error('Los avisos todavía no están activados en VotaCOAC.');
  const permission = await Notification.requestPermission(); if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Has bloqueado los avisos. Actívalos en los ajustes del navegador para esta web.' : 'No has dado permiso para mostrar avisos.');
  const reg = await registration();
  const subscription = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(config.publicKey) });
  return api<{ prefs: Prefs }>('/api/push/subscription', 'PUT', { subscription: subscription.toJSON(), prefs });
}
export async function savePrefs(prefs: Prefs) { const sub = await currentSubscription(); if (!sub) throw new Error('Activa primero los avisos.'); return api<{ prefs: Prefs }>('/api/push/subscription', 'PUT', { subscription: sub.toJSON(), prefs }); }
export async function unsubscribe() { const sub = await currentSubscription(); if (!sub) return; await api('/api/push/subscription', 'DELETE', { endpoint: sub.endpoint }).catch(() => undefined); await sub.unsubscribe(); }
export async function sendTest() { const sub = await currentSubscription(); if (!sub) throw new Error('Activa primero los avisos.'); await api('/api/push/test', 'POST', { endpoint: sub.endpoint }); }

// --- Presencia anónima para «usuarios conectados» del panel. Un identificador aleatorio por navegador, sin datos personales.
export function startPresence() {
  if (typeof window === 'undefined' || process.env.NODE_ENV !== 'production') return () => undefined;
  let visitor = ''; try { visitor = localStorage.getItem('votacoac:visitor') || ''; if (!/^[A-Za-z0-9_-]{16,64}$/.test(visitor)) { visitor = crypto.randomUUID().replace(/-/g, ''); localStorage.setItem('votacoac:visitor', visitor); } } catch { visitor = crypto.randomUUID().replace(/-/g, ''); }
  let timer: ReturnType<typeof setTimeout> | undefined; let delay = 120;
  const beat = async () => { if (document.visibilityState === 'visible') { try { delay = (await api<{ next?: number }>('/api/presence', 'POST', { visitor })).next || 120; } catch { delay = 300; } } timer = setTimeout(beat, delay * 1000); };
  timer = setTimeout(beat, 4000);
  return () => { if (timer) clearTimeout(timer); };
}

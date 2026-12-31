'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import catalog from '@/lib/catalogue-2027.json';
import { api, ApiError, type AppState, type Catalog, type VoteType } from '@/lib/api';
import type { LiveView } from '@/lib/live';
import type { PersonalVote } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { AuthDialog } from './auth-dialog';
const initial: AppState = { catalog: catalog as Catalog, user: null, personal: { votes: [], favorites: [], prediction: { Coro: [], Comparsa: [], Chirigota: [], Cuarteto: [] } }, rankings: { advanced: [], apto: [], aguja: [] }, counts: { votes: 0, participants: 0 }, serverTime: 0 };
type AuthMode = 'login' | 'register' | 'recover';
interface Context {
  state: AppState; loading: boolean; error: string; ready: boolean; authMode: AuthMode | null;
  openAuth: (mode?: AuthMode) => void; closeAuth: () => void; refresh: () => Promise<void>;
  mutate: <T = Record<string, unknown>>(path: string, method: string, body?: unknown) => Promise<T>;
  saveVote: (performanceId: string, type: VoteType, score: number, details?: unknown) => Promise<boolean>;
  /** Estado del directo, actualizado sin recargar la página. */
  live: LiveView | null; refreshLive: () => Promise<void>; clockOffset: number;
  /** Último voto confirmado por el servidor, para la confirmación visual. */
  lastVote: PersonalVote | null;
  favorite: (groupId: string) => Promise<void>; logout: () => Promise<void>;
}
const AppContext = createContext<Context | null>(null);
const PENDING = 'votacoac:pending-vote';
export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(initial); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [ready, setReady] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode | null>(null); const sequence = useRef(0); const { toast } = useToast();
  const [live, setLive] = useState<LiveView | null>(null); const saveVoteRef = useRef<Context['saveVote'] | null>(null); const [clockOffset, setClockOffset] = useState(0); const [lastVote, setLastVote] = useState<PersonalVote | null>(null); const liveSeq = useRef(0);
  const refreshLive = useCallback(async () => {
    const request = ++liveSeq.current;
    try { const sent = Date.now(); const next = await api<LiveView>('/api/live'); if (request === liveSeq.current) { setLive(next); setClockOffset(next.serverTime - Math.round((sent + Date.now()) / 2)); } }
    catch { /* El directo vuelve a intentarlo en el siguiente ciclo; los datos anteriores siguen visibles. */ }
  }, []);
  const refresh = useCallback(async () => {
    const request = ++sequence.current;
    try { const next = await api<AppState>('/api/state'); if (request === sequence.current) { setState(next); setError(''); setReady(true); if (next.live) setLive(current => !current || next.live!.revision >= current.revision ? next.live! : current); } }
    catch (err) { if (request === sequence.current) setError((err as Error).message); }
    finally { if (request === sequence.current) setLoading(false); }
  }, []);
  useEffect(() => {
    void refresh();
    const update = () => { if (document.visibilityState === 'visible') void refresh(); };
    const timer = setInterval(update, 90000); // el directo va aparte por /api/live, mucho más ligero document.addEventListener('visibilitychange', update);
    if (new URLSearchParams(window.location.search).has('admin')) setAuthMode('register');
    return () => { ++sequence.current; clearInterval(timer); document.removeEventListener('visibilitychange', update); };
  }, [refresh]);
  // Directo: cada 5 s con la página visible y el concurso en marcha; cada minuto antes del concurso.
  const liveActive = !!live?.contest.started && live.status !== 'idle';
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>; let stopped = false;
    const loop = async () => { if (document.visibilityState === 'visible') await refreshLive(); if (!stopped) timer = setTimeout(loop, liveActive ? 5000 : live?.contest.started ? 15000 : 60000); };
    timer = setTimeout(loop, liveActive ? 5000 : 15000);
    const wake = () => { if (document.visibilityState === 'visible') void refreshLive(); };
    document.addEventListener('visibilitychange', wake); window.addEventListener('online', wake);
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener('visibilitychange', wake); window.removeEventListener('online', wake); };
  }, [refreshLive, liveActive, live?.contest.started]);
  // Cuando el directo cambia (nueva agrupación, cierre, sesión), se recargan clasificaciones y datos personales una vez.
  const liveRevision = live?.revision; const seenRevision = useRef<number | undefined>(undefined);
  useEffect(() => { if (liveRevision === undefined) return; if (seenRevision.current !== undefined && seenRevision.current !== liveRevision) { const t = setTimeout(() => { void refresh(); }, 400 + Math.random() * 2500); seenRevision.current = liveRevision; return () => clearTimeout(t); } seenRevision.current = liveRevision; }, [liveRevision, refresh]);
  const openAuth = useCallback((mode: AuthMode = 'login') => setAuthMode(mode), []);
  const mutate = useCallback(async <T,>(path: string, method: string, body?: unknown): Promise<T> => {
    ++sequence.current;
    try { const result = await api<T>(path, method, body); await refresh(); return result; }
    catch (err) { if (err instanceof ApiError && err.status === 401 && err.code === 'authentication_required') { setState(s => ({ ...s, user: null, personal: initial.personal })); openAuth(); } throw err; }
  }, [refresh, openAuth]);
  const saveVote = async (performanceId: string, type: VoteType, score: number, details?: unknown) => {
    if (!state.user) {
      // Quien llega desde Instagram pulsa APTO sin cuenta: guardamos su elección y la enviamos al entrar.
      try { sessionStorage.setItem(PENDING, JSON.stringify({ performanceId, type, score, details, at: Date.now() })); } catch { /* almacenamiento no disponible */ }
      openAuth('register'); return false;
    }
    const body = { performanceId, type, score, details };
    let result: { vote: PersonalVote; updated: boolean } | null = null;
    for (let attempt = 0; attempt < 3 && !result; attempt++) {
      try { result = await api<{ vote: PersonalVote; updated: boolean }>('/api/votes', 'POST', body); }
      catch (err) {
        // Sin conexión: se reintenta el mismo voto. Repetirlo nunca crea otro, el servidor actualiza la misma fila.
        if (err instanceof ApiError && err.status === 0 && attempt < 2) { await new Promise(r => setTimeout(r, 1200 * (attempt + 1))); continue; }
        if (err instanceof ApiError && err.status === 401 && err.code === 'authentication_required') { setState(s => ({ ...s, user: null, personal: initial.personal })); openAuth(); }
        toast({ title: (err as Error).message, variant: 'destructive' }); if (err instanceof ApiError && err.status === 423) void refreshLive(); return false;
      }
    }
    if (!result) return false;
    const vote = result.vote; setLastVote(vote);
    setState(s => ({ ...s, personal: { ...s.personal, votes: [vote, ...s.personal.votes.filter(v => !(v.performanceId === vote.performanceId && v.votingType === vote.votingType))] } }));
    toast({ title: result.updated ? 'Voto corregido' : 'Voto registrado', description: 'Guardado en el servidor. Puedes cambiarlo mientras siga abierta la votación.' });
    void refresh(); return true;
  };
  // Voto pendiente de alguien que acaba de registrarse o entrar.
  const userId = state.user?.id;
  useEffect(() => {
    if (!userId) return; let pending: { performanceId: string; type: VoteType; score: number; details?: unknown; at: number } | null = null;
    try { pending = JSON.parse(sessionStorage.getItem(PENDING) || 'null'); sessionStorage.removeItem(PENDING); } catch { pending = null; }
    if (pending && Date.now() - pending.at < 30 * 60000) void saveVoteRef.current?.(pending.performanceId, pending.type, pending.score, pending.details);
  }, [userId]);
  const favorite = async (groupId: string) => {
    if (!state.user) { openAuth('register'); return; }
    try { await mutate('/api/favorites', 'PUT', { groupId, favorite: !state.personal.favorites.includes(groupId) }); }
    catch (err) { toast({ title: (err as Error).message, variant: 'destructive' }); }
  };
  const logout = async () => {
    try { await api('/api/auth/logout', 'POST', {}); ++sequence.current; setState(s => ({ ...s, user: null, personal: initial.personal })); await refresh(); toast({ title: 'Sesión cerrada' }); }
    catch (err) { toast({ title: (err as Error).message, variant: 'destructive' }); }
  };
  saveVoteRef.current = saveVote;
  return <AppContext.Provider value={{ state, loading, ready, error, authMode, openAuth, closeAuth: () => setAuthMode(null), refresh, mutate, saveVote, favorite, logout, live, refreshLive, clockOffset, lastVote }}>{children}<AuthDialog /></AppContext.Provider>;
}
export function useApp() { const context = useContext(AppContext); if (!context) throw new Error('AppProvider is required'); return context; }

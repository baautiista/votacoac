import type { GroupCategory } from './types';

export type LiveStatus = 'idle' | 'live' | 'break' | 'paused' | 'finished';
export interface LivePerformance {
  performanceId: string; sessionId: string; number: number | null; groupId: string; name: string; category: GroupCategory;
  locality: string; author: string; director: string; imageUrl: string; estimatedAt: string; withdrawn: boolean; startedAt?: string | null;
  vote: { open: boolean; opened: boolean; closesAt: string | null };
}
export interface LiveSession { id: string; name: string; phase: string; date: string; time: string; location: string; startsAt: string | null; finished: boolean; performances: number }
export interface LiveLineupItem { performanceId: string; groupId: string; name: string; category: GroupCategory; number: number | null; estimatedAt: string; state: 'done' | 'current' | 'upcoming' | 'withdrawn'; voteOpen: boolean }
export interface LiveView {
  revision: number; serverTime: number; status: LiveStatus; notice: string; delayMinutes: number; breakUntil: string | null;
  contest: { started: boolean; startedAt: string | null; startsAt: string | null; firstSession: LiveSession | null; scheduleKnown: boolean };
  session: LiveSession | null; nextSession: LiveSession | null;
  previous: LivePerformance | null; current: LivePerformance | null; next: LivePerformance | null;
  lineup: LiveLineupItem[]; openPerformances: string[];
  daily?: LiveDaily;
}
/** Votación diaria: cada día de sesión se vota desde `openTime` (hora de Madrid) hasta `closeTime` del día siguiente. */
export interface LiveDaily { enabled: boolean; openTime: string; closeTime: string; session: LiveSession | null; opensAt: string | null; closesAt: string | null; open: boolean; performances: string[] }
/** ¿Se puede votar en algún momento sin esperar a INICIAR? (votación diaria o concurso iniciado). */
export const votingMode = (live: LiveView | null | undefined) => !!live && (live.contest.started || !!live.daily?.enabled);
export interface LiveSuggestion { id: string; action: string; params: Record<string, string>; title: string; reason: string }
export interface LiveAdmin {
  live: { dailyVoting: boolean; dailyOpenTime: string; dailyCloseTime: string; automation: boolean; autoCloseMinutes: number; slotMinutes: number; announcedStartAt: string | null; withdrawn: string[]; notice: string; delayMinutes: number; sessionId: string | null; status: LiveStatus };
  revision: number; view: LiveView; suggestions: LiveSuggestion[];
  preflight: { ready: boolean; checks: { id: string; ok: boolean; label: string; detail: string; blocking: boolean }[] };
  sessions: (LiveSession & { order: string[] })[];
  counts: { performance_id: string; voting_type: string; votes: number; average: number }[];
  tonight: { votes: number; voters: number };
  log: { id: number; action: string; automatic: boolean; actor: string | null; detail: Record<string, unknown>; createdAt: number }[];
  serverTime: number;
}
export const phaseNames: Record<string, string> = { preliminares: 'Preliminares', cuartos: 'Cuartos de final', semifinales: 'Semifinales', final: 'Gran Final' };

/** Partes de una cuenta atrás a partir del reloj del servidor corregido. */
export function countdownParts(target: string | null, now: number) {
  if (!target) return null; const ms = Date.parse(target) - now; if (!Number.isFinite(ms)) return null;
  const total = Math.max(0, Math.floor(ms / 1000));
  return { done: ms <= 0, days: Math.floor(total / 86400), hours: Math.floor(total % 86400 / 3600), minutes: Math.floor(total % 3600 / 60), seconds: total % 60 };
}
export const madridTime = (iso: string | null | undefined, options: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' }) => iso ? new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', ...options }).format(new Date(iso)) : '';

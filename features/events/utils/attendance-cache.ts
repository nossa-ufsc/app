import type { AttendanceSummary } from '../hooks/use-event-attendance';

/**
 * Cache em memória dos últimos resumos de presença vistos. Evita reabrir o mesmo evento
 * com o bloco "Quem vai" vazio e o botão desabilitado enquanto o `getSummary` volta.
 */
const MAX_CACHED_SUMMARIES = 100;
const cache = new Map<string, AttendanceSummary>();

export const getCachedAttendanceSummary = (eventId: string | undefined) =>
  eventId ? cache.get(eventId) : undefined;

export const rememberAttendanceSummary = (eventId: string, summary: AttendanceSummary) => {
  cache.delete(eventId);
  cache.set(eventId, summary);
  while (cache.size > MAX_CACHED_SUMMARIES) {
    cache.delete(cache.keys().next().value!);
  }
};

export const forgetAttendanceSummary = (eventId: string) => {
  cache.delete(eventId);
};

export const clearAttendanceCache = () => {
  cache.clear();
};

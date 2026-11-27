import type { AcademicCalendar } from '@/types';
import { fromIsoDate, getSemesterKey } from '@/features/calendar/utils/academic-calendar';

// Virada de semestre: o token do CAGR dura 1h e o CAS da UFSC não emite refresh token,
// então a grade nova só chega com um login novo. Este módulo decide QUANDO pedir:
// depois do último resultado de ajustes de matrícula do DAE (a grade já está no CAGR)
// e até algumas semanas depois do início das aulas.

/** Sem a data do DAE no calendário, assume uma semana antes do início das aulas. */
const FALLBACK_DAYS_BEFORE_START = 7;
/** Depois disso o aviso some: quem não atualizou até aqui provavelmente não vai mais. */
const DAYS_AFTER_START = 45;
/** "Agora não" / grade ainda não apareceu no CAGR → pergunta de novo depois de N dias. */
export const SNOOZE_DAYS = 3;
/** Horário do lembrete local no dia do resultado (o DAE publica ao longo do dia). */
export const REMINDER_HOUR = 12;

const DAY_MS = 24 * 60 * 60 * 1000;

/** "2027.1" → 20271 (mesmo formato do `semestre` do CAGR). */
export const semesterKeyToNumber = (key: string): number => Number(key.replace('.', ''));

export const nextSemesterKey = (key: string): string => {
  const [year, half] = key.split('.').map(Number);
  return half === 1 ? `${year}.2` : `${year + 1}.1`;
};

/**
 * Semestres que podem estar "abrindo" agora: o da data atual e o seguinte (cobre um
 * resultado de matrícula que saia antes da virada de mês usada por `getSemesterKey`).
 */
export const candidateSemesterKeys = (now: Date): string[] => {
  const current = getSemesterKey(null, now);
  return [current, nextSemesterKey(current)];
};

/** A partir de quando a grade do semestre já deve estar no CAGR. */
export const getReadyDate = (calendar: AcademicCalendar): Date => {
  if (calendar.enrollmentResultDate) return fromIsoDate(calendar.enrollmentResultDate);
  return new Date(fromIsoDate(calendar.startDate).getTime() - FALLBACK_DAYS_BEFORE_START * DAY_MS);
};

/** Fim (exclusivo) da janela: meia-noite do dia seguinte ao último dia de aviso. */
const getExpiryDate = (calendar: AcademicCalendar): Date =>
  new Date(fromIsoDate(calendar.startDate).getTime() + (DAYS_AFTER_START + 1) * DAY_MS);

/** Calendários de semestres mais novos que a grade salva, do mais novo ao mais antigo. */
const newerThan = (calendars: AcademicCalendar[], storedSemester: number) =>
  calendars
    .filter((c) => semesterKeyToNumber(c.semester) > storedSemester)
    .sort((a, b) => semesterKeyToNumber(b.semester) - semesterKeyToNumber(a.semester));

/**
 * O semestre cuja grade já pode ser importada agora (resultado publicado, aulas ainda
 * não muito avançadas) e que é mais novo que a grade salva; null se nada a fazer.
 */
export const pickTransitionTarget = (
  calendars: AcademicCalendar[],
  storedSemester: number | null,
  now: Date
): AcademicCalendar | null => {
  if (storedSemester === null) return null;
  return (
    newerThan(calendars, storedSemester).find(
      (c) => now >= getReadyDate(c) && now < getExpiryDate(c)
    ) ?? null
  );
};

/** Próximo resultado de matrícula ainda no futuro (para agendar o lembrete local). */
export const pickUpcomingTarget = (
  calendars: AcademicCalendar[],
  storedSemester: number | null,
  now: Date
): AcademicCalendar | null => {
  if (storedSemester === null) return null;
  const future = newerThan(calendars, storedSemester).filter((c) => getReadyDate(c) > now);
  return future[future.length - 1] ?? null; // o mais próximo
};

export const getReminderDate = (calendar: AcademicCalendar): Date => {
  const date = getReadyDate(calendar);
  date.setHours(REMINDER_HOUR, 0, 0, 0);
  return date;
};

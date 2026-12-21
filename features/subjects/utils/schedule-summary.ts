import type { SubjectTime } from '@/types';
import { timeToMinutes } from '@/utils/time-mapping';

/**
 * Resumo da semana de uma matéria: um trecho por dia, com a hora em que a
 * primeira aula começa ("Seg 08:20 · Qua 10:10"). O CAGR lista cada aula de
 * 50 min separada, então só o primeiro horário do dia interessa aqui.
 */
export const summarizeSchedule = (schedule: SubjectTime[], weekdays: string[]): string => {
  const firstByDay = new Map<number, string>();
  for (const slot of schedule) {
    if (slot?.weekDay == null || !weekdays[slot.weekDay]) continue;
    const current = firstByDay.get(slot.weekDay);
    if (!current || timeToMinutes(slot.startTime) < timeToMinutes(current)) {
      firstByDay.set(slot.weekDay, slot.startTime);
    }
  }
  return [...firstByDay.entries()]
    .sort(([a], [b]) => a - b)
    .map(([day, start]) => `${weekdays[day]} ${start}`)
    .join(' · ');
};

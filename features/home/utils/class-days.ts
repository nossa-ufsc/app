import type { SemesterPlan } from '@/features/calendar/utils/academic-calendar';
import { toLocalIsoDate } from '@/features/calendar/utils/academic-calendar';

/** No modo manual a data de início é um chute: não esconde nada, vale só o dia da semana. */
export const isClassDay = (plan: SemesterPlan, date: Date): boolean => {
  if (plan.source !== 'official') return true;
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  if (day < plan.startDate) return false;
  if (plan.endDate && day > plan.endDate) return false;
  return !plan.skipDates.has(toLocalIsoDate(day));
};

import {
  getClassesForWeekDay,
  type GroupedClassSlot,
} from '@/features/home/hooks/use-schedule-store';
import type { SemesterPlan } from '@/features/calendar/utils/academic-calendar';
import { isClassDay } from '@/features/home/utils/class-days';
import type { Subject } from '@/types';
import { timeToMinutes } from '@/utils/time-mapping';

import type { MapPlace } from '../types';

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

/** Prédio do mapa para o centro/sala do CAGR ("CTC", "CFH"…): pela sigla, depois pelo nome. */
export function placeForClass(places: MapPlace[], center: string, room = ''): MapPlace | null {
  const c = norm(center);
  if (!c) return null;
  const buildings = places.filter((p) => p.kind === 'building');
  const bySigla = (s: string) =>
    buildings.find((p) => p.short && !p.parent && norm(p.short) === s) ??
    buildings.find((p) => p.short && norm(p.short) === s);
  return (
    bySigla(c) ??
    bySigla(norm(room).split(/[\s-]/)[0]) ??
    buildings.find((p) => norm(p.name).includes(c)) ??
    null
  );
}

export interface NextClass {
  slot: GroupedClassSlot;
  /** true = a aula já começou. */
  ongoing: boolean;
  startMin: number;
}

/** Aula em andamento ou a próxima de hoje (nada se o dia já acabou ou não é dia letivo). */
export function nextClassToday(
  subjects: Subject[] | null | undefined,
  now: Date,
  plan: SemesterPlan
): NextClass | null {
  if (!isClassDay(plan, now)) return null;
  const minute = now.getHours() * 60 + now.getMinutes();
  for (const slot of getClassesForWeekDay(subjects, now.getDay())) {
    const start = timeToMinutes(slot.time.startTime);
    const end = timeToMinutes(slot.time.endTime);
    if (end > minute) return { slot, ongoing: start <= minute, startMin: start };
  }
  return null;
}

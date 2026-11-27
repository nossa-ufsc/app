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

/** Centro onde o aluno tem mais aulas (ex.: engenharia → "CTC"): vista inicial do mapa. */
export function mainCenter(subjects: Subject[] | null | undefined): string | null {
  const count = new Map<string, number>();
  for (const s of subjects ?? []) {
    if (s.ignored) continue;
    for (const sc of s.schedule ?? []) {
      const c = (sc.center || '').trim().toUpperCase();
      if (c) count.set(c, (count.get(c) ?? 0) + (sc.classCount ?? 1));
    }
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/**
 * Folga (min) entre chegar a pé e o início da aula: positiva = chega antes. Só quando a rota é de
 * "você" até o prédio da próxima aula, que ainda não começou.
 */
export function classArrivalSlack(
  next: NextClass | null,
  target: MapPlace | null,
  from: MapPlace | null,
  to: MapPlace | null,
  walkMinutes: number,
  now: Date
): number | null {
  if (!next || next.ongoing || !target || to?.id !== target.id || from?.id !== 'me') return null;
  return next.startMin - (now.getHours() * 60 + now.getMinutes() + walkMinutes);
}

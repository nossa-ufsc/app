import { useMemo } from 'react';

import { useSemesterPlan } from '@/features/calendar/hooks/use-semester-plan';
import { useEnvironmentStore } from '@/utils/use-environment-store';

import type { MapPlace } from '../types';
import { mainCenter, nextClassToday, placeForClass } from '../utils/next-class';

/**
 * Aula em andamento ou a próxima de hoje e o prédio dela no mapa, mais o centro onde o aluno tem
 * mais aulas (vista inicial do mapa).
 */
export function useNextClass(places: MapPlace[], now: Date) {
  const subjects = useEnvironmentStore((s) => s.subjects);
  const semesterPlan = useSemesterPlan();
  const next = useMemo(
    () => nextClassToday(subjects, now, semesterPlan),
    [subjects, now, semesterPlan]
  );
  const target = useMemo(
    () => (next ? placeForClass(places, next.slot.time.center, next.slot.time.room) : null),
    [next, places]
  );
  const homeFocus = useMemo(() => mainCenter(subjects), [subjects]);
  return { next, target, homeFocus };
}

import { useMemo } from 'react';
import { AppState } from 'react-native';
import { create } from 'zustand';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { timeToMinutes, areClassesConsecutive } from '@/utils/time-mapping';
import { getActiveSubjects } from '@/utils/subjects';
import type { Subject } from '@/types';

export interface GroupedClassSlot {
  subject: Subject;
  classCount: number;
  consecutiveClasses: number;
  time: {
    startTime: string;
    endTime: string;
    room: string;
    center: string;
  };
}

/** "CTC INE 101"; sem repetir o centro quando a sala já começa com ele ("CTC 107", não "CTC CTC 107"). */
export const formatClassPlace = (center?: string, room?: string) => {
  const c = (center ?? '').trim();
  const r = (room ?? '').trim();
  if (!c) return r;
  if (!r) return c;
  return r.toUpperCase().startsWith(c.toUpperCase()) ? r : `${c} ${r}`;
};

interface ScheduleState {
  selectedDay: number;
  setSelectedDay: (day: number) => void;
  /** Dia (toDateString) em que `selectedDay` foi inicializado. */
  today: string;
  syncToday: () => void;
}

export const useScheduleStore = create<ScheduleState>()((set, get) => ({
  selectedDay: new Date().getDay(),
  setSelectedDay: (day: number) => set({ selectedDay: day }),
  today: new Date().toDateString(),
  syncToday: () => {
    const now = new Date();
    if (get().today === now.toDateString()) return;
    set({ today: now.toDateString(), selectedDay: now.getDay() });
  },
}));

AppState.addEventListener('change', (state) => {
  if (state === 'active') useScheduleStore.getState().syncToday();
});

export function getClassesForWeekDay(
  subjects: Subject[] | null | undefined,
  weekDay: number
): GroupedClassSlot[] {
  if (!subjects) return [];

  const allClasses = getActiveSubjects(subjects)
    .flatMap((subject) =>
      (subject.schedule || [])
        .filter((schedule) => schedule?.weekDay === weekDay)
        .map((schedule) => ({
          subject,
          classCount: schedule.classCount ?? 1,
          time: {
            startTime: schedule.startTime || '',
            endTime: schedule.endTime || '',
            room: schedule.room || '',
            center: schedule.center || '',
          },
        }))
    )
    .filter((classInfo) => classInfo.time.startTime && classInfo.time.endTime);

  const sortedClasses = allClasses.sort(
    (a, b) => timeToMinutes(a.time.startTime) - timeToMinutes(b.time.startTime)
  );

  return sortedClasses.reduce<GroupedClassSlot[]>((acc, currentClass, index) => {
    if (index === 0) {
      return [{ ...currentClass, consecutiveClasses: currentClass.classCount - 1 }];
    }

    const previousClass = acc[acc.length - 1];
    const isSameSubject = previousClass.subject.id === currentClass.subject.id;
    const isConsecutive = areClassesConsecutive(
      previousClass.time.endTime,
      currentClass.time.startTime
    );

    if (isSameSubject && isConsecutive) {
      acc[acc.length - 1] = {
        ...previousClass,
        consecutiveClasses: previousClass.consecutiveClasses + currentClass.classCount,
        time: {
          ...previousClass.time,
          endTime: currentClass.time.endTime,
        },
      };
    } else {
      acc.push({ ...currentClass, consecutiveClasses: currentClass.classCount - 1 });
    }

    return acc;
  }, []);
}

export const useClassesForDay = (overrideWeekDay?: number) => {
  const selectedDay = useScheduleStore((state) => state.selectedDay);
  const subjects = useEnvironmentStore((state) => state.subjects);
  const day = overrideWeekDay ?? selectedDay;

  return useMemo(() => getClassesForWeekDay(subjects, day), [subjects, day]);
};

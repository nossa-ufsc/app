import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMenu } from '@/features/menu/hooks/use-menu';
import { useMenuRestaurant } from '@/features/menu/hooks/use-menu-restaurant';
import { isRestaurantClosed } from '@/features/menu/utils/restaurants';
import {
  defaultMeal,
  getMenuForDay,
  hasImageMenu,
  summarizeMenuDay,
  type MenuDaySummary,
} from '@/features/menu/utils/menu';
import { useSemesterPlan } from '@/features/calendar/hooks/use-semester-plan';
import type { SemesterPlan } from '@/features/calendar/utils/academic-calendar';
import type { MenuMeal, Subject } from '@/types';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { timeToMinutes } from '@/utils/time-mapping';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import {
  formatClassPlace,
  getClassesForWeekDay,
  type GroupedClassSlot,
} from './use-schedule-store';
import { getWeekToShow, isClassDay } from '../utils/class-days';

export const tabular = { fontVariant: ['tabular-nums'] as const };

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const minutesOf = (date: Date) => date.getHours() * 60 + date.getMinutes();

export const formatClock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** "25 min", "1h", "1h 50". */
export const formatDuration = (minutes: number) => {
  if (minutes < 60) return `${minutes}\u00A0min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h\u00A0${String(m).padStart(2, '0')}` : `${h}h`;
};

/** Evita palavra curta sozinha na última linha ("Objetos I", "Cálculo 2"). */
export const noOrphan = (text: string) => text.replace(/ (\S{1,3})$/, '\u00A0$1');

export const placeOf = (slot: GroupedClassSlot) =>
  formatClassPlace(slot.time.center, slot.time.room);

/** Relógio da home: atualiza a cada 30 s para o "em 10 min" andar sozinho. */
export const useNow = () => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  return now;
};

export type NextDayClass = { slot: GroupedClassSlot; date: Date; offset: number };

/** Aulas de `date`: nenhuma em feriado, recesso ou fora do semestre (calendário oficial). */
export const getClassesForDate = (
  subjects: Subject[] | null | undefined,
  date: Date,
  plan: SemesterPlan
) => (isClassDay(plan, date) ? getClassesForWeekDay(subjects, date.getDay()) : []);

export function findNextDayClass(
  subjects: Subject[] | null | undefined,
  today: Date,
  plan: SemesterPlan
) {
  for (let offset = 1; offset <= 7; offset++) {
    const date = new Date(today);
    date.setDate(today.getDate() + offset);
    const [first] = getClassesForDate(subjects, date, plan);
    if (first) return { slot: first, date, offset } as NextDayClass;
  }
  return null;
}

export type DayState = 'no-subjects' | 'upcoming' | 'ongoing' | 'done' | 'free';

/** Tudo o que a home precisa saber sobre as aulas de hoje em relação a `now`. */
export const useDayPlan = (now: Date) => {
  const subjects = useEnvironmentStore((state) => state.subjects);
  const semesterPlan = useSemesterPlan();
  const dayKey = now.toDateString();
  const nowMinutes = minutesOf(now);

  const { classes, nextDay } = useMemo(() => {
    const today = new Date(dayKey);
    return {
      classes: getClassesForDate(subjects, today, semesterPlan),
      nextDay: findNextDayClass(subjects, today, semesterPlan),
    };
  }, [subjects, dayKey, semesterPlan]);

  const featuredIndex = classes.findIndex((slot) => timeToMinutes(slot.time.endTime) > nowMinutes);
  const featured = featuredIndex >= 0 ? classes[featuredIndex] : null;
  const start = featured ? timeToMinutes(featured.time.startTime) : 0;
  const end = featured ? timeToMinutes(featured.time.endTime) : 0;

  let state: DayState;
  if (!subjects?.length) state = 'no-subjects';
  else if (featured) state = nowMinutes >= start ? 'ongoing' : 'upcoming';
  else state = classes.length > 0 ? 'done' : 'free';

  return {
    state,
    classes,
    featured,
    featuredIndex,
    later: featured ? classes.slice(featuredIndex + 1) : [],
    minutesUntil: start - nowMinutes,
    minutesLeft: end - nowMinutes,
    progress: featured ? Math.min(1, Math.max(0, (nowMinutes - start) / (end - start))) : 0,
    nextDay,
    nowMinutes,
  };
};

export const useNextDayLabel = () => {
  const { t } = useTranslation();
  return (next: NextDayClass) =>
    next.offset === 1
      ? t('homeHub.tomorrow')
      : capitalize(next.date.toLocaleDateString(getDateLocale(), { weekday: 'long' }));
};

/** Dias de `date` em diante, só com a data (o horário do aparelho não importa). */
const addDays = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

export type ClassWeekDay = {
  date: Date;
  isToday: boolean;
  classes: { slot: GroupedClassSlot; past: boolean }[];
};

/** Semana de aulas em colunas: segunda a sexta, e sábado só quando tem aula. */
export const useClassWeek = (now: Date) => {
  const subjects = useEnvironmentStore((state) => state.subjects);
  const plan = useSemesterPlan();
  const nowMinutes = minutesOf(now);
  const classesLeftToday = getClassesForDate(subjects, now, plan).some(
    (slot) => timeToMinutes(slot.time.endTime) > nowMinutes
  );
  const monday = getWeekToShow(now, classesLeftToday);
  const today = addDays(now, 0).getTime();

  const days = [0, 1, 2, 3, 4, 5]
    .map((offset): ClassWeekDay => {
      const date = addDays(monday, offset);
      const isToday = date.getTime() === today;
      return {
        date,
        isToday,
        classes: getClassesForDate(subjects, date, plan).map((slot) => ({
          slot,
          past:
            date.getTime() < today || (isToday && timeToMinutes(slot.time.endTime) <= nowMinutes),
        })),
      };
    })
    .filter((day, index) => index < 5 || day.classes.length > 0);

  return {
    days,
    isNextWeek: monday.getTime() > today,
    isEmpty: days.every((day) => day.classes.length === 0),
  };
};

/** Quantos dias além do atual o layout "Próximos dias" mostra. */
const UPCOMING_MENU_DAYS = 3;

export type RuToday = {
  tomorrow: boolean;
  meal: MenuMeal;
  /** `closed` = RU fechado por tempo indeterminado; `closedDay` = só não abre nesse dia. */
  today: MenuDaySummary | { status: 'loading' | 'error' | 'image' | 'closed' };
  /** Dias seguintes já publicados, na mesma refeição. */
  upcoming: { date: Date; menu: Exclude<MenuDaySummary, { status: 'none' }> }[];
};

/** Cardápio do RU selecionado para a refeição mais próxima de `now`. */
export const useRuToday = (now: Date): RuToday => {
  const { selected } = useMenuRestaurant();
  const { data: menu, isLoading, error } = useMenu();
  // Depois do jantar, o próximo cardápio que interessa é o almoço de amanhã.
  const tomorrow = minutesOf(now) > 19 * 60 + 30;
  const day = addDays(now, tomorrow ? 1 : 0);
  const meal = tomorrow ? 'almoco' : defaultMeal(now);
  const only = (status: 'loading' | 'error' | 'image' | 'closed' | 'none'): RuToday => ({
    tomorrow,
    meal,
    today: { status },
    upcoming: [],
  });

  if (isLoading) return only('loading');
  if (isRestaurantClosed(selected, menu)) return only('closed');
  if (error) return only('error');
  if (!menu) return only('none');
  if (hasImageMenu(menu)) return only('image');

  const upcoming: RuToday['upcoming'] = [];
  for (let offset = 1; offset <= UPCOMING_MENU_DAYS; offset++) {
    const date = addDays(day, offset);
    const summary = summarizeMenuDay(getMenuForDay(menu, date), meal);
    if (summary.status !== 'none') upcoming.push({ date, menu: summary });
  }
  return { tomorrow, meal, today: summarizeMenuDay(getMenuForDay(menu, day), meal), upcoming };
};

export type { GroupedClassSlot };

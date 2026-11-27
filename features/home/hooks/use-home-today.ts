import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMenu } from '@/features/menu/hooks/use-menu';
import { useMenuRestaurant } from '@/features/menu/hooks/use-menu-restaurant';
import { isRestaurantClosed } from '@/features/menu/utils/restaurants';
import {
  defaultMeal,
  filterDishesByMeal,
  formatDishName,
  formatMenuItem,
  getMenuForDay,
  hasImageMenu,
} from '@/features/menu/utils/menu';
import { useSemesterPlan } from '@/features/calendar/hooks/use-semester-plan';
import type { SemesterPlan } from '@/features/calendar/utils/academic-calendar';
import type { Subject } from '@/types';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { timeToMinutes } from '@/utils/time-mapping';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import {
  formatClassPlace,
  getClassesForWeekDay,
  type GroupedClassSlot,
} from './use-schedule-store';
import { isClassDay } from '../utils/class-days';

export const tabular = { fontVariant: ['tabular-nums'] as const };
const DAY_MS = 24 * 60 * 60 * 1000;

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

export type RuToday = {
  title: string;
  tomorrow?: boolean;
  meal: 'almoco' | 'jantar';
  status: 'loading' | 'error' | 'image' | 'dishes' | 'closed' | 'none';
  main?: string;
  vegetarian?: string;
  side?: string;
  items: string[];
};

/** Cardápio do RU selecionado para a refeição mais próxima de `now`. */
export const useRuToday = (now: Date): RuToday => {
  const { selected } = useMenuRestaurant();
  const { data: menu, isLoading, error } = useMenu();
  // Depois do jantar, o próximo cardápio que interessa é o almoço de amanhã.
  const tomorrow = minutesOf(now) > 19 * 60 + 30;
  const day = tomorrow ? new Date(now.getTime() + DAY_MS) : now;
  const meal = tomorrow ? 'almoco' : defaultMeal(now);
  const title = selected?.label ?? 'RU';

  if (isLoading) return { title, tomorrow, meal, status: 'loading', items: [] };
  if (isRestaurantClosed(selected, menu))
    return { title, tomorrow, meal, status: 'closed', items: [] };
  if (error) return { title, tomorrow, meal, status: 'error', items: [] };
  if (menu && hasImageMenu(menu)) return { title, tomorrow, meal, status: 'image', items: [] };

  const dayMenu = menu ? getMenuForDay(menu, day) : null;
  if (dayMenu?.pratos?.length) {
    const dishes = filterDishesByMeal(dayMenu.pratos, meal);
    const pick = (category: string) => {
      const dish = dishes.find((d) => d.categoria === category);
      return dish ? formatDishName(dish.nome) : undefined;
    };
    // Sem carne (RUs só vegetarianos), a opção vegetariana vira o prato principal.
    const meat = pick('carne');
    const vegetarian = pick('vegetariano');
    return {
      title,
      tomorrow,
      meal,
      status: 'dishes',
      main: meat ?? vegetarian,
      vegetarian: meat ? vegetarian : undefined,
      side: pick('guarnicao'),
      items: [],
    };
  }
  if (dayMenu?.itens?.length) {
    const items = dayMenu.itens.map(formatMenuItem);
    return { title, tomorrow, meal, status: 'dishes', main: items[0], items: items.slice(1, 4) };
  }
  return { title, tomorrow, meal, status: 'none', items: [] };
};

export type { GroupedClassSlot };

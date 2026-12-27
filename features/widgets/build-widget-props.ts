import type { TFunction } from 'i18next';

import type { Menu, MenuMeal, Subject } from '@/types';
import type {
  MenuWidgetProps,
  ScheduleWidgetProps,
  WidgetMeal,
  WidgetMenuDay,
} from '@/widgets/types';
import {
  convertSubjectsToWidgetWeek,
  semesterPlanToWidgetClassDays,
} from '@/utils/subjects-to-widget-adapter';
import type { SemesterPlan } from '@/features/calendar/utils/academic-calendar';
import { timeToMinutes } from '@/utils/time-mapping';
import {
  filterDishesByMeal,
  formatDishName,
  formatMenuItem,
  isClosedMenuDay,
  isMenuOutdated,
} from '@/features/menu/utils/menu';

const pad = (value: number) => String(value).padStart(2, '0');
const toDateKey = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export const buildScheduleProps = (
  subjects: Subject[] | null,
  t: TFunction,
  plan: SemesterPlan
): ScheduleWidgetProps => ({
  week: convertSubjectsToWidgetWeek(subjects),
  classDays: semesterPlanToWidgetClassDays(plan),
  hasSubjects: !!subjects?.length,
  labels: {
    weekdays: t('common.weekdaysAbbr', { returnObjects: true }) as string[],
    noClassesToday: t('widgets.schedule.noClassesToday'),
    doneForToday: t('widgets.schedule.doneForToday'),
    noSubjects: t('widgets.schedule.noSubjects'),
    now: t('widgets.schedule.now'),
  },
});

/**
 * Momentos em que o widget de aulas muda (iOS): meia-noite de cada dia e o
 * início/fim de cada aula, cobrindo a próxima semana. O layout calcula o resto
 * a partir de `environment.date`.
 */
export const scheduleTimelineDates = (props: ScheduleWidgetProps, now = new Date()) => {
  const dates = new Set<number>([now.getTime()]);
  for (let offset = 0; offset < 7; offset += 1) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    if (offset > 0) dates.add(day.getTime());
    props.week[day.getDay()].forEach((item) => {
      [item.start, item.end].forEach((time) => {
        const minutes = timeToMinutes(time);
        dates.add(new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes).getTime());
      });
    });
  }
  return [...dates]
    .filter((time) => time >= now.getTime())
    .sort((a, b) => a - b)
    .map((time) => new Date(time));
};

const summarizeMeal = (
  item: { itens: string[]; pratos?: Parameters<typeof filterDishesByMeal>[0] },
  meal: MenuMeal
): WidgetMeal => {
  // Sem prato, o widget mostra o aviso de que não tem cardápio.
  if (isClosedMenuDay(item)) return {};
  if (item.pratos?.length) {
    const dishes = filterDishesByMeal(item.pratos, meal);
    const pick = (category: 'carne' | 'vegetariano' | 'guarnicao') => {
      const dish = dishes.find((d) => d.categoria === category);
      return dish ? formatDishName(dish.nome) : undefined;
    };
    return { main: pick('carne'), vegetarian: pick('vegetariano'), side: pick('guarnicao') };
  }
  // Cardápio antigo (só texto): o 1º item é a base (arroz/feijão), depois prato e complemento.
  const [main, side] = item.itens.slice(1, 3).map(formatMenuItem);
  return { main: main || undefined, side: side || undefined };
};

export const buildMenuProps = (
  menu: Menu | undefined,
  restaurantLabel: string | null,
  t: TFunction
): MenuWidgetProps => {
  const days: WidgetMenuDay[] = [];
  if (menu && Array.isArray(menu.cardapio) && !isMenuOutdated(menu)) {
    menu.cardapio.forEach((item) => {
      const [day, month, year] = (item.data ?? '').split('/').map(Number);
      if (!day || !month) return;
      const date = new Date(year || new Date().getFullYear(), month - 1, day);
      days.push({
        date: toDateKey(date),
        lunch: summarizeMeal(item, 'almoco'),
        dinner: summarizeMeal(item, 'jantar'),
      });
    });
  }

  return {
    restaurant: restaurantLabel ?? '',
    days,
    labels: {
      lunch: t('menu.meals.almoco'),
      dinner: t('menu.meals.jantar'),
      tomorrow: t('widgets.menu.tomorrow'),
      vegetarian: t('widgets.menu.vegetarian'),
      noMenu: t('widgets.menu.noMenu'),
      chooseRestaurant: t('widgets.menu.chooseRestaurant'),
    },
  };
};

/** Momentos em que o widget do RU troca de refeição (iOS), na semana do cardápio. */
export const menuTimelineDates = (now = new Date()) => {
  const dates: Date[] = [now];
  for (let offset = 0; offset < 7; offset += 1) {
    const y = now.getFullYear();
    const m = now.getMonth();
    const d = now.getDate() + offset;
    [new Date(y, m, d, 0, 0), new Date(y, m, d, 14, 30), new Date(y, m, d, 20, 0)].forEach(
      (date) => {
        if (date.getTime() > now.getTime()) dates.push(date);
      }
    );
  }
  return dates;
};

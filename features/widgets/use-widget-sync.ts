import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { useTranslation } from 'react-i18next';

import ScheduleWidget from '@/widgets/schedule-widget';
import MenuWidget from '@/widgets/menu-widget';
import type { MenuWidgetProps, ScheduleWidgetProps } from '@/widgets/types';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { useSemesterPlan } from '@/features/calendar/hooks/use-semester-plan';
import { useMenu } from '@/features/menu/hooks/use-menu';
import { useMenuRestaurant } from '@/features/menu/hooks/use-menu-restaurant';
import {
  buildMenuProps,
  buildScheduleProps,
  menuTimelineDates,
  scheduleTimelineDates,
} from './build-widget-props';

/**
 * No Android a ponte converte as props para `Map<String, Any?>` e recusa campos
 * `undefined` ("Value is undefined, expected an Object"): o widget nunca atualizava.
 * O ida-e-volta em JSON remove esses campos (o iOS aceita como está).
 */
const forAndroid = <T>(props: T): T => JSON.parse(JSON.stringify(props)) as T;

const pushSchedule = (props: ScheduleWidgetProps) => {
  if (Platform.OS === 'ios') {
    ScheduleWidget.updateTimeline(scheduleTimelineDates(props).map((date) => ({ date, props })));
  } else {
    ScheduleWidget.updateSnapshot(forAndroid(props));
  }
};

const pushMenu = (props: MenuWidgetProps) => {
  if (Platform.OS === 'ios') {
    MenuWidget.updateTimeline(menuTimelineDates().map((date) => ({ date, props })));
  } else {
    MenuWidget.updateSnapshot(forAndroid(props));
  }
};

const safely = (task: () => void) => {
  try {
    task();
  } catch (error) {
    // Widget não deve derrubar o app (ex.: build sem a extensão).
    console.warn('Widget update failed:', error);
  }
};

/**
 * Mantém os widgets de aulas e do RU em dia: reenvia quando as matérias, o
 * cardápio ou o idioma mudam e sempre que o app volta para o primeiro plano
 * (a timeline do iOS cobre só a próxima semana).
 */
export const useWidgetSync = () => {
  const { t, i18n } = useTranslation();
  const subjects = useEnvironmentStore((state) => state.subjects);
  const semesterPlan = useSemesterPlan();
  const { selected } = useMenuRestaurant();
  const { data: menu, isLoading, error: menuError } = useMenu();

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const push = () => safely(() => pushSchedule(buildScheduleProps(subjects, t, semesterPlan)));
    push();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') push();
    });
    return () => subscription.remove();
  }, [subjects, semesterPlan, t, i18n.language]);

  useEffect(() => {
    // Sem resposta (offline sem cópia salva): mantém o que o widget já tinha.
    if (Platform.OS === 'web' || isLoading || menuError) return;
    const push = () => safely(() => pushMenu(buildMenuProps(menu, selected?.label ?? null, t)));
    push();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') push();
    });
    return () => subscription.remove();
  }, [menu, isLoading, menuError, selected?.label, t, i18n.language]);
};

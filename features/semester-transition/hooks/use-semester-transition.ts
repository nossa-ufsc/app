import { useEffect, useMemo } from 'react';
import { AppState } from 'react-native';
import { useQueries } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { useTranslation } from 'react-i18next';
import type { AcademicCalendar } from '@/types';
import { selectCalendarCampus, useEnvironmentStore } from '@/utils/use-environment-store';
import { getBundledAcademicCalendar } from '@/features/calendar/utils/academic-calendar';
import { fetchAcademicCalendar } from '@/features/calendar/utils/fetch-academic-calendar';
import {
  candidateSemesterKeys,
  getReminderDate,
  pickTransitionTarget,
  pickUpcomingTarget,
} from '../utils/semester-transition';
import { useSemesterTransitionStore } from './use-semester-transition-store';
import { SEMESTER_REMINDER_PREFIX } from '@/utils/local-reminders';

/**
 * Descobre se a grade de um semestre novo já pode ser importada (para o aviso na
 * home) e agenda um lembrete local para o dia do resultado das matrículas.
 */
export const useSemesterTransition = () => {
  const semester = useEnvironmentStore((state) => state.semester);
  const campus = useEnvironmentStore(selectCalendarCampus);
  const isAuthenticated = useEnvironmentStore((state) => state.isAuthenticated);
  const isGuest = useEnvironmentStore((state) => state.isGuest);
  const cagrLinked = useEnvironmentStore((state) => state.user?.cagrLinked !== false);
  const notificationsEnabled = useEnvironmentStore((state) => state.notificationsEnabled);
  const snoozedUntil = useSemesterTransitionStore((state) => state.snoozedUntil);
  const { t } = useTranslation();

  // Convidado e quem entrou sem CAGR (pós) não têm grade para trazer; sem semestre
  // salvo não há com o que comparar.
  const enabled = isAuthenticated && !isGuest && cagrLinked && !!campus && semester !== null;
  const keys = useMemo(() => candidateSemesterKeys(new Date()), []);

  const queries = useQueries({
    queries: keys.map((key) => ({
      queryKey: ['academic-calendar', key, campus],
      enabled,
      queryFn: async (): Promise<AcademicCalendar | null> => {
        const bundled = getBundledAcademicCalendar(key, campus);
        try {
          return (await fetchAcademicCalendar(key, campus!)) ?? bundled;
        } catch {
          return bundled;
        }
      },
      staleTime: 1000 * 60 * 60 * 12,
    })),
  });

  const calendars = queries.map((q) => q.data).filter((c): c is AcademicCalendar => !!c);
  const calendarsKey = calendars.map((c) => `${c.semester}:${c.enrollmentResultDate}`).join('|');

  const { target, upcoming } = useMemo(() => {
    if (!enabled) return { target: null, upcoming: null };
    const now = new Date();
    return {
      target: pickTransitionTarget(calendars, semester, now),
      upcoming: pickUpcomingTarget(calendars, semester, now),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, semester, calendarsKey]);

  const isSnoozed = target ? (snoozedUntil[target.semester] ?? 0) > Date.now() : false;

  // Lembrete local no dia do resultado. Desligar notificações ou sair da conta apagam
  // tudo, então confere de novo sempre que o app volta ao primeiro plano.
  useEffect(() => {
    if (!upcoming || !notificationsEnabled) return;
    const identifier = `${SEMESTER_REMINDER_PREFIX}${upcoming.semester}`;

    const ensureReminder = async () => {
      try {
        const { granted } = await Notifications.getPermissionsAsync();
        if (!granted) return;
        const scheduled = await Notifications.getAllScheduledNotificationsAsync();
        if (scheduled.some((n) => n.identifier === identifier)) return;
        const date = getReminderDate(upcoming);
        if (date.getTime() <= Date.now()) return;
        await Notifications.scheduleNotificationAsync({
          identifier,
          content: {
            title: t('semesterTransition.reminderTitle', { semester: upcoming.semester }),
            body: t('semesterTransition.reminderBody'),
            data: { type: 'semester-transition', semester: upcoming.semester },
          },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
        });
      } catch (error) {
        console.warn('Failed to schedule semester transition reminder:', error);
      }
    };

    ensureReminder();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') ensureReminder();
    });
    return () => sub.remove();
  }, [upcoming, notificationsEnabled, t]);

  return {
    /** Semestre cuja grade já pode ser importada (independe do adiamento). */
    target,
    /** Deve mostrar o aviso agora. */
    shouldPrompt: !!target && !isSnoozed,
  };
};

import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { MMKV } from 'react-native-mmkv';
import type { CalendarClassItem, SavedEvent } from '@/types';
import { useCalendarStore } from '@/features/calendar/hooks/calendar-store';
import { i18n } from './i18n';
import { getDateLocale } from './i18n/get-date-locale';
import { useEnvironmentStore } from './use-environment-store';

/**
 * O iOS só guarda os 64 agendamentos mais próximos (Android ~500): as aulas vão numa
 * janela móvel, completada ao voltar pro app, deixando vaga para os lembretes da pessoa.
 */

export const CLASS_REMINDER_PREFIX = 'class-';
export const SEMESTER_REMINDER_PREFIX = 'semester-transition-';

const DAY_MS = 24 * 60 * 60 * 1000;

const IS_IOS = Platform.OS === 'ios';
/** Teto de pendentes no iOS (64), com folga para lembretes criados entre aberturas. */
const IOS_TOTAL_BUDGET = 56;
const CLASS_WINDOW_DAYS = IS_IOS ? 14 : 28;
const CLASS_MAX = IS_IOS ? 40 : 300;

const migrationStorage = new MMKV({ id: 'local-reminders' });
const MIGRATION_KEY = 'version';
// 3: lembretes passaram a levar `data.url` (tocar abre a tela certa); reagenda os antigos.
const MIGRATION_VERSION = 3;

// Rebuilds da grade, recargas e top-ups mexem no mesmo conjunto de notificações.
// Serializa para não duplicar aulas nem cancelar o que outro acabou de agendar.
let scheduleLock: Promise<unknown> = Promise.resolve();
export const withScheduleLock = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = scheduleLock.then(fn, fn);
  scheduleLock = run.catch(() => undefined);
  return run;
};

const markMigrated = () => {
  try {
    migrationStorage.set(MIGRATION_KEY, MIGRATION_VERSION);
  } catch {
    // sem MMKV: na próxima abertura faz a migração de novo, sem prejuízo
  }
};

const remindersEnabled = () => useEnvironmentStore.getState().notificationsEnabled;

const scheduleAt = (
  content: Notifications.NotificationContentInput,
  date: Date,
  identifier?: string
) =>
  Notifications.scheduleNotificationAsync({
    identifier,
    content,
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
  });

const formatTime = (date: Date) =>
  date.toLocaleTimeString(getDateLocale(), { hour: '2-digit', minute: '2-digit' });

/**
 * No iOS, antes de agendar um lembrete da pessoa, libera a vaga da aula mais distante
 * se o teto estiver cheio: o próximo top-up repõe as aulas dentro do orçamento.
 */
const makeRoomForPriorityReminder = async () => {
  if (!IS_IOS) return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    if (scheduled.length < IOS_TOTAL_BUDGET) return;
    const classes = scheduled
      .filter((n) => n.identifier.startsWith(CLASS_REMINDER_PREFIX))
      .map((n) => ({ id: n.identifier, at: classTriggerFromIdentifier(n.identifier) }))
      .sort((a, b) => b.at - a.at);
    const excess = scheduled.length - IOS_TOTAL_BUDGET + 1;
    await Promise.allSettled(
      classes.slice(0, excess).map((n) => Notifications.cancelScheduledNotificationAsync(n.id))
    );
  } catch (error) {
    console.warn('Não deu pra liberar vaga de lembrete:', error);
  }
};

export const scheduleCalendarItemReminder = async (
  itemId: string,
  title: string,
  description: string,
  date: Date,
  { skipMakeRoom = false }: { skipMakeRoom?: boolean } = {}
) => {
  if (!remindersEnabled()) return;
  const notificationDate = new Date(date);
  if (notificationDate.getTime() <= Date.now()) return;
  if (!skipMakeRoom) await makeRoomForPriorityReminder();

  return scheduleAt(
    {
      title: i18n.t('notifications.reminderTitle', { title }),
      body: description,
      data: { url: `/calendar-item?itemId=${encodeURIComponent(itemId)}` },
    },
    notificationDate
  );
};

export const scheduleSavedEventReminder = async (
  eventId: string,
  snapshot: SavedEvent['snapshot'],
  date: Date,
  { skipMakeRoom = false }: { skipMakeRoom?: boolean } = {}
) => {
  if (!remindersEnabled()) return;
  const notificationDate = new Date(date);
  if (notificationDate.getTime() <= Date.now()) return;
  if (!skipMakeRoom) await makeRoomForPriorityReminder();

  const location = snapshot.location?.trim();
  let body: string;
  if (snapshot.is_all_day) {
    body = location
      ? i18n.t('notifications.eventReminderAllDay', { location })
      : i18n.t('notifications.eventReminderAllDayNoPlace');
  } else {
    const time = formatTime(new Date(snapshot.start_date));
    body = location
      ? i18n.t('notifications.eventReminderBody', { time, location })
      : i18n.t('notifications.eventReminderBodyNoPlace', { time });
  }

  return scheduleAt(
    { title: snapshot.name, body, data: { url: `/event/${encodeURIComponent(eventId)}` } },
    notificationDate
  );
};

/** Id determinístico por ocorrência: `class-<disparo em ms>-<matéria>`. */
const classIdentifier = (item: CalendarClassItem, trigger: Date) =>
  `${CLASS_REMINDER_PREFIX}${trigger.getTime()}-${item.subject.id}`;

const classTriggerFromIdentifier = (identifier: string) =>
  Number(identifier.slice(CLASS_REMINDER_PREFIX.length).split('-')[0]) || 0;

const scheduleClassReminder = (item: CalendarClassItem, trigger: Date, delayMinutes: number) => {
  const date = new Date(item.date);
  const className = item.subject.name;
  const place = item.description;
  const time = formatTime(date);
  const body = place
    ? i18n.t('notifications.classBodyWithPlace', { className, place, time })
    : i18n.t('notifications.classBodyNoPlace', { className, time });

  return scheduleAt(
    {
      title: i18n.t('notifications.classTitle', { minutes: delayMinutes }),
      body,
      data: { url: `/subject/${encodeURIComponent(item.subject.id)}` },
    },
    trigger,
    classIdentifier(item, trigger)
  );
};

/** Chamar dentro do `withScheduleLock`. */
const syncClassRemindersUnlocked = async () => {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const scheduledClasses = scheduled.filter((n) => n.identifier.startsWith(CLASS_REMINDER_PREFIX));

  const { notificationsEnabled, notificationDelay } = useEnvironmentStore.getState();
  const delayMinutes = notificationDelay || 0;
  const desired = new Map<string, { item: CalendarClassItem; trigger: Date }>();

  if (notificationsEnabled) {
    const others = scheduled.length - scheduledClasses.length;
    const budget = IS_IOS ? Math.max(0, Math.min(CLASS_MAX, IOS_TOTAL_BUDGET - others)) : CLASS_MAX;
    const now = Date.now();
    const horizon = now + CLASS_WINDOW_DAYS * DAY_MS;

    const candidates = useCalendarStore
      .getState()
      .classItems.map((item) => ({
        item,
        trigger: new Date(new Date(item.date).getTime() - delayMinutes * 60 * 1000),
      }))
      .filter(({ trigger }) => trigger.getTime() > now && trigger.getTime() <= horizon)
      .sort((a, b) => a.trigger.getTime() - b.trigger.getTime());

    for (const candidate of candidates) {
      if (desired.size >= budget) break;
      desired.set(classIdentifier(candidate.item, candidate.trigger), candidate);
    }
  }

  await Promise.allSettled(
    scheduledClasses
      .filter((n) => !desired.has(n.identifier))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier))
  );

  const existing = new Set(scheduledClasses.map((n) => n.identifier));
  const results = await Promise.allSettled(
    [...desired]
      .filter(([identifier]) => !existing.has(identifier))
      .map(([, { item, trigger }]) => scheduleClassReminder(item, trigger, delayMinutes))
  );
  const failures = results.filter((result) => result.status === 'rejected');
  if (failures.length > 0) {
    console.error('Error scheduling class notifications:', failures);
  }
};

/** Aulas por último: ficam com o que sobrar do orçamento. Chamar dentro do lock. */
export const rescheduleAllLocalRemindersUnlocked = async () => {
  if (!remindersEnabled()) {
    await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
    // Também conta como migrado: senão o cancelamento rodaria a cada volta ao app.
    markMigrated();
    return;
  }

  const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  await Promise.allSettled(
    scheduled
      .filter((n) => !n.identifier.startsWith(SEMESTER_REMINDER_PREFIX))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier))
  );

  // Estado lido depois do cancelamento e item a item: algo editado no meio (fora do
  // lock, ex. um evento salvo pela tela) não fica com lembrete duplicado ou órfão.
  for (const id of useCalendarStore.getState().items.map((item) => item.id)) {
    const item = useCalendarStore.getState().items.find((current) => current.id === id);
    if (!item) continue;
    if (!item.notificationId && !(item.notificationEnabled && item.notificationDate)) continue;
    let notificationId: string | undefined;
    if (item.notificationEnabled && item.notificationDate) {
      try {
        notificationId = await scheduleCalendarItemReminder(
          item.id,
          item.title,
          item.description || '',
          new Date(item.notificationDate),
          { skipMakeRoom: true }
        );
      } catch (error) {
        console.error('Error rescheduling calendar item notification:', error);
      }
    }
    useCalendarStore.getState().updateItemWithoutNotification(item.id, { notificationId });
  }

  for (const eventId of useCalendarStore.getState().savedEvents.map((saved) => saved.eventId)) {
    const saved = useCalendarStore
      .getState()
      .savedEvents.find((current) => current.eventId === eventId);
    if (!saved) continue;
    if (!saved.notificationId && !(saved.notificationEnabled && saved.notificationDate)) continue;
    let notificationId: string | undefined;
    if (saved.notificationEnabled && saved.notificationDate) {
      try {
        notificationId = await scheduleSavedEventReminder(
          saved.eventId,
          saved.snapshot,
          new Date(saved.notificationDate),
          { skipMakeRoom: true }
        );
      } catch (error) {
        console.error('Error rescheduling saved event notification:', error);
      }
    }
    useCalendarStore
      .getState()
      .updateSavedEventWithoutNotification(saved.eventId, { notificationId });
  }

  try {
    await syncClassRemindersUnlocked();
  } catch (error) {
    console.error('Error syncing class notifications:', error);
  }

  markMigrated();
};

export const rescheduleAllLocalReminders = () =>
  withScheduleLock(rescheduleAllLocalRemindersUnlocked);

export const syncClassReminders = () =>
  withScheduleLock(async () => {
    try {
      await syncClassRemindersUnlocked();
    } catch (error) {
      console.error('Error syncing class notifications:', error);
    }
  });

export const cancelAllLocalReminders = () =>
  withScheduleLock(() => Notifications.cancelAllScheduledNotificationsAsync());

/**
 * Completa a janela das aulas. Na primeira vez depois da atualização reagenda tudo:
 * versões antigas agendavam o semestre inteiro com ids aleatórios.
 */
export const topUpLocalReminders = () => {
  const { isAuthenticated } = useEnvironmentStore.getState();
  if (!isAuthenticated) return Promise.resolve();
  let migrated = false;
  try {
    migrated = migrationStorage.getNumber(MIGRATION_KEY) === MIGRATION_VERSION;
  } catch {
    migrated = false;
  }
  return migrated ? syncClassReminders() : rescheduleAllLocalReminders();
};

export const useLocalRemindersTopUp = () => {
  const isAuthenticated = useEnvironmentStore((state) => state.isAuthenticated);

  useEffect(() => {
    if (!isAuthenticated) return;
    topUpLocalReminders().catch(() => {});
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') topUpLocalReminders().catch(() => {});
    });
    return () => sub.remove();
  }, [isAuthenticated]);
};

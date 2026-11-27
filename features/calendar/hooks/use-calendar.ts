import { CalendarColor, CalendarItem, Event, SavedEvent } from '@/types';
import { useCalendarNotifications } from './use-calendar-notifications';
import { generateRandomId } from '@/utils/generate-random-id';
import {
  getDefaultReminderDate,
  snapshotChanged,
  timesChanged,
  toSnapshot,
} from '../utils/saved-event';
import { getSavedEvents, useCalendarStore } from './calendar-store';
import { withScheduleLock } from '@/utils/local-reminders';
import { useMoodleStore } from '@/features/moodle/hooks/use-moodle-store';

export {
  getCalendarItems,
  getClassItems,
  getSavedEvents,
  removeCalendarItemsWithoutNotification,
  useCalendarItemsList,
  useSavedEventsList,
} from './calendar-store';

/** Eventos com salvamento em andamento (trava de duplo toque). */
const savingEvents = new Set<string>();

export const useCalendar = () => {
  const {
    items,
    classItems,
    savedEvents,
    saveEventWithoutNotification,
    removeSavedEventWithoutNotification,
    updateSavedEventWithoutNotification,
    getSavedEvent,
    getSavedEventsByDate,
    addItemWithoutNotification,
    addClassItem,
    setClassItems,
    getItemsByDate,
    getClassItemsByDate,
    getItemsByDateAndSubject,
    getItemsBySubject,
    removeItemWithoutNotification,
    updateItemWithoutNotification,
    clearCalendarWithoutNotification,
    clearSavedEventsWithoutNotification,
  } = useCalendarStore();

  const { scheduleNotification, scheduleEventNotification, cancelItemNotification } =
    useCalendarNotifications();

  /**
   * Agenda o lembrete sem deixar uma falha (permissão negada, alarme exato no
   * Android) impedir o item de ser salvo. `failed` avisa a tela para contar à pessoa.
   */
  const trySchedule = async (
    schedule: () => Promise<string | undefined>
  ): Promise<{ notificationId?: string; failed: boolean }> => {
    try {
      return { notificationId: await schedule(), failed: false };
    } catch (error) {
      console.warn('Lembrete não agendado:', error);
      return { notificationId: undefined, failed: true };
    }
  };

  /** Devolve `{ reminderFailed }` para a tela avisar quando o lembrete não foi agendado. */
  // Agendar e gravar o id ficam no mesmo lock do reagendamento geral: senão uma edição
  // no meio dele deixaria lembrete duplicado ou órfão.
  const addItem = (newItem: Omit<CalendarItem, 'id'>) =>
    withScheduleLock(() => addItemNow(newItem));

  const addItemNow = async (newItem: Omit<CalendarItem, 'id'>) => {
    const id = generateRandomId();
    const { notificationId, failed } = newItem.notificationEnabled
      ? await trySchedule(() => scheduleNotification({ ...newItem, id } as CalendarItem))
      : { notificationId: undefined, failed: false };

    const itemWithNotification = {
      ...newItem,
      id,
      date: new Date(newItem.date),
      notificationId,
    };

    addItemWithoutNotification(itemWithNotification);
    return { reminderFailed: failed };
  };

  const removeItem = (id: string) =>
    withScheduleLock(async () => {
      const item = useCalendarStore.getState().items.find((current) => current.id === id);

      if (item?.notificationId) {
        await cancelItemNotification(item.notificationId);
      }
      if (item?.externalId) {
        useMoodleStore.getState().dismissActivity(item.externalId);
      }

      removeItemWithoutNotification(id);
    });

  /** Devolve um item apagado (o "Desfazer"), com o mesmo id e o lembrete reagendado. */
  const restoreItem = (item: CalendarItem) =>
    withScheduleLock(async () => {
      addItemWithoutNotification({ ...item, date: new Date(item.date), notificationId: undefined });
      if (item.notificationEnabled && item.notificationDate) {
        const notificationId = await scheduleNotification(item);
        if (notificationId) updateItemWithoutNotification(item.id, { notificationId });
      }
    });

  const updateItem = (id: string, updatedItem: Partial<CalendarItem>) =>
    withScheduleLock(() => updateItemNow(id, updatedItem));

  const updateItemNow = async (id: string, updatedItem: Partial<CalendarItem>) => {
    const currentItem = useCalendarStore.getState().items.find((item) => item.id === id);

    if (currentItem?.notificationId) {
      await cancelItemNotification(currentItem.notificationId).catch(() => {});
    }

    const newItem = { ...currentItem, ...updatedItem };
    const { notificationId, failed } = updatedItem.notificationEnabled
      ? await trySchedule(() => scheduleNotification(newItem as CalendarItem))
      : { notificationId: undefined, failed: false };

    updateItemWithoutNotification(id, { ...updatedItem, notificationId });
    return { reminderFailed: failed };
  };

  /** Logout: apaga itens, aulas e eventos salvos (senão passam para a próxima conta). */
  const clearCalendar = async () => {
    const notificationIds = [
      ...items.map((item) => item.notificationId),
      ...getSavedEvents().map((saved) => saved.notificationId),
    ].filter((id): id is string => !!id);
    await Promise.allSettled(notificationIds.map((id) => cancelItemNotification(id)));

    clearCalendarWithoutNotification();
    clearSavedEventsWithoutNotification();
  };

  /** Salva o evento no calendário do app e agenda o lembrete padrão. Idempotente. */
  const saveEvent = async (event: Event) => {
    // Dois toques rápidos passariam pelos dois `getSavedEvent` antes do primeiro
    // `await` terminar e agendariam dois lembretes.
    if (getSavedEvent(event.id) || savingEvents.has(event.id)) return { reminderFailed: false };
    savingEvents.add(event.id);
    try {
      return await withScheduleLock(() => saveEventNow(event));
    } finally {
      savingEvents.delete(event.id);
    }
  };

  const saveEventNow = async (event: Event) => {
    const snapshot = toSnapshot(event);
    const reminderDate = getDefaultReminderDate(snapshot);
    const saved: SavedEvent = {
      eventId: event.id,
      savedAt: new Date().toISOString(),
      snapshot,
      notificationEnabled: true,
      notificationDate: reminderDate?.toISOString(),
    };

    const { notificationId, failed } = await trySchedule(() => scheduleEventNotification(saved));
    saved.notificationId = notificationId;
    saveEventWithoutNotification(saved);
    return { reminderFailed: failed };
  };

  const unsaveEvent = (eventId: string) =>
    withScheduleLock(async () => {
      const saved = getSavedEvent(eventId);

      if (saved?.notificationId) {
        await cancelItemNotification(saved.notificationId);
      }

      removeSavedEventWithoutNotification(eventId);
    });

  const isEventSaved = (eventId: string) => savedEvents.some((saved) => saved.eventId === eventId);

  const setSavedEventColor = (eventId: string, color: CalendarColor | undefined) =>
    updateSavedEventWithoutNotification(eventId, { color });

  /**
   * Reconcilia os snapshots com a lista fresca do servidor. Eventos ausentes da lista
   * são mantidos (a query só traz futuros do campus atual) — nunca apaga sozinho.
   */
  const refreshSavedEvents = (events: Event[]) =>
    withScheduleLock(() => refreshSavedEventsNow(events));

  const refreshSavedEventsNow = async (events: Event[]) => {
    const freshById = new Map(events.map((event) => [event.id, event]));

    for (const saved of getSavedEvents()) {
      const fresh = freshById.get(saved.eventId);
      if (!fresh) continue;

      const snapshot = toSnapshot(fresh);
      if (!snapshotChanged(saved.snapshot, snapshot)) continue;

      if (!timesChanged(saved.snapshot, snapshot)) {
        updateSavedEventWithoutNotification(saved.eventId, { snapshot });
        continue;
      }

      // Mudou início/fim: reagenda o lembrete a partir das novas datas. Uma falha
      // num evento não pode impedir os outros de atualizarem.
      const reminderDate = saved.notificationEnabled ? getDefaultReminderDate(snapshot) : null;
      const next: SavedEvent = {
        ...saved,
        snapshot,
        notificationDate: reminderDate?.toISOString(),
        notificationId: undefined,
      };
      try {
        if (saved.notificationId) {
          await cancelItemNotification(saved.notificationId).catch(() => {});
        }
        next.notificationId = await scheduleEventNotification(next);
      } catch (error) {
        console.warn('Lembrete do evento salvo não reagendado:', error);
      }
      updateSavedEventWithoutNotification(saved.eventId, next);
    }
  };

  return {
    items,
    addItem,
    getItemsByDate,
    getClassItemsByDate,
    getItemsByDateAndSubject,
    getItemsBySubject,
    removeItem,
    restoreItem,
    updateItem,
    clearCalendar,
    clearCalendarWithoutNotification,
    classItems,
    addClassItem,
    setClassItems,
    savedEvents,
    saveEvent,
    unsaveEvent,
    isEventSaved,
    setSavedEventColor,
    getSavedEvent,
    getSavedEventsByDate,
    refreshSavedEvents,
  };
};

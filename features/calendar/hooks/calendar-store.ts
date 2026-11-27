// Fora do `useCalendar` para os lembretes locais lerem sem ciclo de import.
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { MMKV } from 'react-native-mmkv';
import { CalendarClassItem, CalendarItem, SavedEvent, Subject } from '@/types';
import { expandSavedEvent } from '../utils/expand-saved-event';

const persistedCalendarStorage = new MMKV({
  id: 'calendar-storage',
});

interface CalendarState {
  items: CalendarItem[];
  classItems: CalendarClassItem[];
  savedEvents: SavedEvent[];
  addItemWithoutNotification: (item: CalendarItem) => void;
  addClassItem: (item: CalendarClassItem) => void;
  setClassItems: (items: CalendarClassItem[]) => void;
  getItemsByDate: (date: Date) => CalendarItem[];
  getClassItemsByDate: (date: Date) => CalendarClassItem[];
  getItemsByDateAndSubject: (date: Date, subject: Subject) => CalendarItem[] | undefined;
  getItemsBySubject: (subject: Subject) => CalendarItem[];
  removeItemWithoutNotification: (id: string) => void;
  removeItemsWithoutNotification: (ids: string[]) => void;
  updateItemWithoutNotification: (id: string, item: Partial<CalendarItem>) => void;
  clearCalendarWithoutNotification: () => void;
  clearSavedEventsWithoutNotification: () => void;
  saveEventWithoutNotification: (saved: SavedEvent) => void;
  removeSavedEventWithoutNotification: (eventId: string) => void;
  updateSavedEventWithoutNotification: (eventId: string, saved: Partial<SavedEvent>) => void;
  getSavedEvent: (eventId: string) => SavedEvent | undefined;
  getSavedEventsByDate: (day: Date) => SavedEvent[];
}

const systemStorageZustandAdapter = {
  getItem: (name: string) => {
    const value = persistedCalendarStorage.getString(name);
    return value ?? null;
  },
  setItem: (name: string, value: string) => {
    persistedCalendarStorage.set(name, value);
  },
  removeItem: (name: string) => {
    persistedCalendarStorage.delete(name);
  },
};

const isSameDay = (date1: Date, date2: Date) => {
  return (
    date1.getFullYear() === date2.getFullYear() &&
    date1.getMonth() === date2.getMonth() &&
    date1.getDate() === date2.getDate()
  );
};

export const useCalendarStore = create<CalendarState>()(
  persist(
    (set, get) => ({
      items: [],
      classItems: [],
      savedEvents: [],

      addItemWithoutNotification: (newItem) => {
        set((state) => ({
          items: [...state.items, newItem],
        }));
      },

      addClassItem: (newItem) => {
        set((state) => ({
          classItems: [...state.classItems, newItem],
        }));
      },

      setClassItems: (newItems) => {
        set(() => ({
          classItems: newItems,
        }));
      },

      getItemsByDate: (date) => {
        return get().items.filter((item) => isSameDay(new Date(item.date), date));
      },

      getClassItemsByDate: (date) => {
        return get().classItems.filter((item) => isSameDay(new Date(item.date), date));
      },

      getItemsByDateAndSubject: (date: Date, subject: Subject) => {
        return get().items.filter(
          (item) => isSameDay(new Date(item.date), date) && item.subject.id === subject.id
        );
      },

      getItemsBySubject: (subject: Subject) => {
        return get().items.filter((item) => item.subject.id === subject.id);
      },

      removeItemWithoutNotification: (id) => {
        set((state) => ({
          items: state.items.filter((item) => item.id !== id),
        }));
      },

      removeItemsWithoutNotification: (ids) => {
        set((state) => ({
          items: state.items.filter((item) => !ids.includes(item.id)),
        }));
      },

      updateItemWithoutNotification: (id, updatedItem) => {
        set((state) => ({
          items: state.items.map((item) => (item.id === id ? { ...item, ...updatedItem } : item)),
        }));
      },

      clearCalendarWithoutNotification: () => {
        set({ items: [], classItems: [] });
      },

      clearSavedEventsWithoutNotification: () => {
        set({ savedEvents: [] });
      },

      saveEventWithoutNotification: (saved) => {
        set((state) => ({
          savedEvents: [...state.savedEvents.filter((e) => e.eventId !== saved.eventId), saved],
        }));
      },

      removeSavedEventWithoutNotification: (eventId) => {
        set((state) => ({
          savedEvents: state.savedEvents.filter((saved) => saved.eventId !== eventId),
        }));
      },

      updateSavedEventWithoutNotification: (eventId, updated) => {
        set((state) => ({
          savedEvents: state.savedEvents.map((saved) =>
            saved.eventId === eventId ? { ...saved, ...updated } : saved
          ),
        }));
      },

      getSavedEvent: (eventId) => get().savedEvents.find((saved) => saved.eventId === eventId),

      // Consulta por faixa (não por igualdade de dia): eventos podem durar vários dias
      // ou atravessar a meia-noite.
      getSavedEventsByDate: (day) => {
        const now = Date.now();
        return get().savedEvents.filter((saved) => expandSavedEvent(saved, day, now) !== null);
      },
    }),
    {
      name: 'calendar-storage-v2',
      version: 1,
      // v0 não tinha `savedEvents`; o resto do estado é preservado como está.
      migrate: (persisted, version) => {
        const state = persisted as Partial<CalendarState>;
        if (version < 1) {
          return { ...state, savedEvents: state?.savedEvents ?? [] } as CalendarState;
        }
        return state as CalendarState;
      },
      storage: createJSONStorage(() => systemStorageZustandAdapter),
    }
  )
);

export const getCalendarItems = (): CalendarItem[] => useCalendarStore.getState().items;

export const removeCalendarItemsWithoutNotification = (ids: string[]) =>
  useCalendarStore.getState().removeItemsWithoutNotification(ids);

export const getSavedEvents = (): SavedEvent[] => useCalendarStore.getState().savedEvents;

/** Assinaturas enxutas pros marcadores do seletor de mês (sem montar o `useCalendar`). */
export const useSavedEventsList = () => useCalendarStore((state) => state.savedEvents);
export const useCalendarItemsList = () => useCalendarStore((state) => state.items);
export const getClassItems = (): CalendarClassItem[] => useCalendarStore.getState().classItems;

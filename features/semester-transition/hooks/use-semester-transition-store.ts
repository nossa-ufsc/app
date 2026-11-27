import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { MMKV } from 'react-native-mmkv';
import { SNOOZE_DAYS } from '../utils/semester-transition';

const storage = new MMKV({ id: 'semester-transition-storage' });

interface SemesterTransitionState {
  /** semestre ("2027.1") → timestamp até quando não perguntar de novo. */
  snoozedUntil: Record<string, number>;
  snooze: (semesterKey: string, days?: number) => void;
  isSnoozed: (semesterKey: string, now?: number) => boolean;
}

export const useSemesterTransitionStore = create<SemesterTransitionState>()(
  persist(
    (set, get) => ({
      snoozedUntil: {},
      snooze: (semesterKey, days = SNOOZE_DAYS) => {
        set((state) => ({
          snoozedUntil: {
            ...state.snoozedUntil,
            [semesterKey]: Date.now() + days * 24 * 60 * 60 * 1000,
          },
        }));
      },
      isSnoozed: (semesterKey, now = Date.now()) => (get().snoozedUntil[semesterKey] ?? 0) > now,
    }),
    {
      name: 'semester-transition',
      storage: createJSONStorage(() => ({
        getItem: (name) => storage.getString(name) ?? null,
        setItem: (name, value) => storage.set(name, value),
        removeItem: (name) => storage.delete(name),
      })),
      partialize: (state) => ({ snoozedUntil: state.snoozedUntil }),
    }
  )
);

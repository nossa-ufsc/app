import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { MMKV } from 'react-native-mmkv';
import { SNOOZE_DAYS } from '../utils/semester-transition';

const storage = new MMKV({ id: 'semester-transition-storage' });

/** Última mudança que o Moodle fez sozinho na grade (para o resumo e o PostHog). */
export interface MoodleAutoSync {
  semester: number;
  kind: 'transition' | 'incremental';
  /** Nomes das disciplinas novas. */
  added: string[];
  at: number;
  /** O resumo já foi mostrado (a virada aparece uma vez por semestre). */
  seen: boolean;
  /** Os eventos já foram para o PostHog. */
  reported: boolean;
}

interface SemesterTransitionState {
  /** semestre ("2027.1") → timestamp até quando não perguntar de novo. */
  snoozedUntil: Record<string, number>;
  snooze: (semesterKey: string, days?: number) => void;
  isSnoozed: (semesterKey: string, now?: number) => boolean;
  autoSync: MoodleAutoSync | null;
  recordAutoSync: (entry: Omit<MoodleAutoSync, 'seen' | 'reported' | 'at'>) => void;
  markAutoSyncSeen: () => void;
  markAutoSyncReported: () => void;
  /** Logout ou grade nova do CAGR: o resumo do Moodle não vale mais. */
  clearAutoSync: () => void;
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
      autoSync: null,
      recordAutoSync: (entry) =>
        set((state) => {
          const previous = state.autoSync;
          // Matérias que chegam aos poucos no mesmo semestre somam ao resumo ainda não visto.
          const merge = previous && previous.semester === entry.semester && !previous.seen;
          return {
            autoSync: {
              ...entry,
              kind: merge && previous.kind === 'transition' ? 'transition' : entry.kind,
              added: merge ? [...new Set([...previous.added, ...entry.added])] : entry.added,
              at: Date.now(),
              seen: false,
              reported: false,
            },
          };
        }),
      markAutoSyncSeen: () =>
        set((state) => (state.autoSync ? { autoSync: { ...state.autoSync, seen: true } } : state)),
      clearAutoSync: () => set({ autoSync: null }),
      markAutoSyncReported: () =>
        set((state) =>
          state.autoSync ? { autoSync: { ...state.autoSync, reported: true } } : state
        ),
    }),
    {
      name: 'semester-transition',
      storage: createJSONStorage(() => ({
        getItem: (name) => storage.getString(name) ?? null,
        setItem: (name, value) => storage.set(name, value),
        removeItem: (name) => storage.delete(name),
      })),
      partialize: (state) => ({ snoozedUntil: state.snoozedUntil, autoSync: state.autoSync }),
    }
  )
);

import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  AppTab,
  Subject,
  User,
  Campus,
  AcademicCalendar,
  CalendarColor,
  CalendarColorKind,
  CalendarTypeColorPrefs,
  EventCategoryFilter,
  HomeLayouts,
  HomeSection,
} from '@/types';
import { i18n, detectDeviceLanguage, SupportedLanguage } from './i18n';

import { createEncryptedMMKV } from './encrypted-mmkv';

export interface ScheduleSource {
  semester: number;
  source: 'cagr' | 'moodle';
}

const persistedEnvironmentStorage = createEncryptedMMKV('environment-storage');

interface EnvironmentState {
  user: User | null;
  subjects: Subject[] | null;
  isAuthenticated: boolean;
  // Duração manual em semanas — só usada quando não há calendário acadêmico oficial
  // para o semestre × campus (ver features/calendar/utils/academic-calendar.ts).
  semesterDuration: number;
  // CAGR semester identifier (YYYYN, e.g. 20261) from the imported grade; used to
  // anchor the calendar to the correct semester start. Null for guest/dev.
  semester: number | null;
  // De onde veio a grade de `semester`: a do CAGR nunca é sobrescrita pelo Moodle
  // (features/semester-transition/utils/reconcile-moodle-semester.ts). Null nas contas
  // antigas, em que a grade salva sempre veio do CAGR.
  scheduleSource: ScheduleSource | null;
  // Calendário acadêmico oficial (DAE) do semestre × campus do usuário, sincronizado
  // do Supabase (features/calendar/utils/academic-calendar.ts). Null até a primeira
  // sincronização; o fallback empacotado cobre o meio-tempo.
  academicCalendar: AcademicCalendar | null;
  notificationDelay: number;
  notificationsEnabled: boolean;
  // Campus que a pessoa está vendo (mapa, RU, ônibus, eventos, fórum). Livre, só no aparelho.
  campus: Campus | null;
  // Campus de vínculo, decidido no servidor pelo CAGR. Só nele dá para postar no fórum e
  // divulgar eventos; também ancora o calendário acadêmico. Null até o primeiro login.
  homeCampus: Campus | null;
  // Restaurante (RU) escolhido na aba Cardápio — chave da tabela `menus`. Null =
  // padrão do campus (ver features/menu/utils/restaurants.ts). Zerado ao trocar campus.
  menuRestaurant: string | null;
  setUser: (user: User | null) => void;
  setSubjects: (subjects: Subject[] | null) => void;
  setIsAuthenticated: (isAuthenticated: boolean) => void;
  setSemesterDuration: (duration: number) => void;
  setSemester: (semester: number | null) => void;
  setScheduleSource: (source: ScheduleSource | null) => void;
  setAcademicCalendar: (calendar: AcademicCalendar | null) => void;
  setNotificationDelay: (delay: number) => void;
  setNotificationsEnabled: (enabled: boolean) => void;
  setCampus: (campus: Campus) => void;
  /** Novo campus de vínculo; quem estava vendo o antigo passa a ver o novo. */
  setHomeCampus: (campus: Campus) => void;
  setMenuRestaurant: (key: string | null) => void;
  clearEnvironment: () => void;
  isGuest: boolean;
  setIsGuest: (isGuest: boolean) => void;
  // Ids of "What's New" items the user has already seen. Deliberately not reset
  // on logout so news isn't re-shown on the same device.
  seenNewsIds: string[];
  markNewsSeen: (id: string) => void;
  // User-selected language override. Null means "follow the device locale".
  language: SupportedLanguage | null;
  setLanguage: (language: SupportedLanguage | null) => void;
  calendarTypeColors: CalendarTypeColorPrefs;
  setCalendarTypeColor: (kind: CalendarColorKind, color: CalendarColor | undefined) => void;
  // Filtro padrão de tipo de evento na seção "No campus" da tela inicial.
  homeEventCategory: EventCategoryFilter;
  setHomeEventCategory: (category: EventCategoryFilter) => void;
  // Ordem das seções da tela inicial. Null = padrão; leia com `resolveHomeSections`
  // (features/home/utils/home-sections.ts), que completa ordens salvas por versões antigas.
  homeSections: HomeSection[] | null;
  setHomeSections: (sections: HomeSection[]) => void;
  // Seções escondidas: saem da tela inicial, mas guardam a posição e o layout.
  hiddenHomeSections: HomeSection[];
  setHomeSectionHidden: (section: HomeSection, hidden: boolean) => void;
  // Só o que a pessoa mudou; leia com `resolveHomeLayouts`.
  homeLayouts: Partial<HomeLayouts>;
  setHomeLayout: <S extends HomeSection>(section: S, layout: HomeLayouts[S]) => void;
  // Abas da barra de baixo, na ordem. Null = padrão; leia com `resolveTabs`
  // (features/tab-bar/utils/tabs.ts), que garante uma barra válida.
  tabs: AppTab[] | null;
  setTabs: (tabs: AppTab[] | null) => void;
  // Aba que abre com o app; leia com `resolveMainTab`.
  mainTab: AppTab | null;
  setMainTab: (tab: AppTab | null) => void;
}

const systemStorageZustandAdadpter = {
  getItem: (name: string) => {
    const value = persistedEnvironmentStorage.getString(name);
    return value ?? null;
  },
  setItem: (name: string, value: string) => {
    persistedEnvironmentStorage.set(name, value);
  },
  removeItem: (name: string) => {
    persistedEnvironmentStorage.delete(name);
  },
};

export const useEnvironmentStore = create<EnvironmentState>()(
  persist(
    (set, get) => ({
      user: null,
      subjects: null,
      isAuthenticated: false,
      semesterDuration: 18,
      semester: null,
      scheduleSource: null,
      academicCalendar: null,
      notificationDelay: 15,
      notificationsEnabled: true,
      campus: null,
      homeCampus: null,
      menuRestaurant: null,

      setUser: (user) => {
        set({
          user,
          isAuthenticated: !!user?.enrollmentNumber,
        });
      },

      setSubjects: (subjects) => {
        // Os widgets são atualizados por `useWidgetSync` quando `subjects` muda.
        set({ subjects });
      },

      setIsAuthenticated: (isAuthenticated) => {
        set({ isAuthenticated });
      },

      setSemesterDuration: (duration) => {
        set({ semesterDuration: duration });
      },

      setSemester: (semester) => {
        set({ semester });
      },

      setScheduleSource: (scheduleSource) => {
        set({ scheduleSource });
      },

      setAcademicCalendar: (academicCalendar) => {
        set({ academicCalendar });
      },

      setNotificationDelay: (delay) => {
        set({ notificationDelay: delay });
      },

      setNotificationsEnabled: (enabled) => {
        set({ notificationsEnabled: enabled });
      },

      setCampus: (campus) => {
        set({ campus, menuRestaurant: null });
      },

      setHomeCampus: (homeCampus) => {
        const { campus, homeCampus: previous } = get();
        if (previous === homeCampus && campus) return;
        const followHome = !campus || campus === previous || !previous;
        set({
          homeCampus,
          ...(followHome && campus !== homeCampus
            ? { campus: homeCampus, menuRestaurant: null }
            : {}),
        });
      },

      setMenuRestaurant: (key) => {
        set({ menuRestaurant: key });
      },

      clearEnvironment: () => {
        set({
          user: null,
          subjects: null,
          isAuthenticated: false,
          semesterDuration: 18,
          semester: null,
          scheduleSource: null,
          academicCalendar: null,
          notificationDelay: 15,
          notificationsEnabled: true,
          campus: Campus.FLORIANOPOLIS,
          homeCampus: null,
          menuRestaurant: null,
          homeEventCategory: 'all',
          homeSections: null,
          hiddenHomeSections: [],
          homeLayouts: {},
          tabs: null,
          mainTab: null,
          isGuest: false,
        });
      },

      isGuest: false,
      setIsGuest: (isGuest) => {
        set({ isGuest });
      },
      seenNewsIds: [],
      markNewsSeen: (id) => {
        set((state) =>
          state.seenNewsIds.includes(id) ? state : { seenNewsIds: [...state.seenNewsIds, id] }
        );
      },

      language: null,
      setLanguage: (language) => {
        set({ language });
        i18n.changeLanguage(language ?? detectDeviceLanguage());
      },

      calendarTypeColors: {},
      setCalendarTypeColor: (kind, color) => {
        set((state) => {
          const next = { ...state.calendarTypeColors };
          if (color) next[kind] = color;
          else delete next[kind];
          return { calendarTypeColors: next };
        });
      },

      homeEventCategory: 'all',
      setHomeEventCategory: (homeEventCategory) => {
        set({ homeEventCategory });
      },

      homeSections: null,
      setHomeSections: (homeSections) => {
        set({ homeSections });
      },

      hiddenHomeSections: [],
      setHomeSectionHidden: (section, hidden) => {
        set((state) => {
          const others = state.hiddenHomeSections.filter((id) => id !== section);
          return { hiddenHomeSections: hidden ? [...others, section] : others };
        });
      },

      homeLayouts: {},
      setHomeLayout: (section, layout) => {
        set((state) => ({ homeLayouts: { ...state.homeLayouts, [section]: layout } }));
      },

      tabs: null,
      setTabs: (tabs) => {
        set({ tabs });
      },

      mainTab: null,
      setMainTab: (mainTab) => {
        set({ mainTab });
      },
    }),
    {
      name: 'environment-storage',
      storage: createJSONStorage(() => systemStorageZustandAdadpter),
    }
  )
);

/** Campus do calendário acadêmico: o de vínculo, não o que está sendo visto. */
export const selectCalendarCampus = (state: Pick<EnvironmentState, 'homeCampus' | 'campus'>) =>
  state.homeCampus ?? state.campus;

// MMKV-backed persistence hydrates synchronously, so the persisted language
// preference (if any) is already available right after store creation.
const persistedLanguage = useEnvironmentStore.getState().language;
if (persistedLanguage) {
  i18n.changeLanguage(persistedLanguage);
}

// O store abriu vazio porque o keychain não respondeu: relê o que estava em disco.
// Com MMKV a releitura é síncrona: quem ouvir depois já vê o estado real.
persistedEnvironmentStorage.onLateOpen(() => {
  Promise.resolve(useEnvironmentStore.persist.rehydrate()).catch(() => {});
  const language = useEnvironmentStore.getState().language;
  if (language) i18n.changeLanguage(language);
});

/** Falso enquanto o store deste aparelho não abriu: o estado em memória ainda não é o real. */
export const isEnvironmentStorageOpen = () => persistedEnvironmentStorage.isOpen();

/** Resolve quando o store abrir, já com o estado relido do disco. */
export const whenEnvironmentStorageOpen = (): Promise<void> =>
  new Promise((resolve) => {
    if (persistedEnvironmentStorage.isOpen()) {
      resolve();
      return;
    }
    const unsubscribe = persistedEnvironmentStorage.onLateOpen(() => {
      unsubscribe();
      resolve();
    });
  });

/** Para segurar a interface enquanto o store não abriu, em vez de mostrar o app deslogado. */
export const useEnvironmentStorageReady = () =>
  useSyncExternalStore(persistedEnvironmentStorage.onLateOpen, isEnvironmentStorageOpen);

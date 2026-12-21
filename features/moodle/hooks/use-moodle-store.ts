import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { createEncryptedMMKV } from '@/utils/encrypted-mmkv';
import type {
  MoodleActivity,
  MoodleAnnouncement,
  MoodleAttendanceSummary,
  MoodleCourse,
  MoodleGradeGroup,
  MoodleGradeItem,
  MoodleMaterialTopic,
} from '../api/moodle-client';
import { saveMoodleToken } from '../storage/moodle-token';
import { stripMoodleTokenFromUrl } from '../utils/open-moodle-material';

const moodleStorage = createEncryptedMMKV('moodle-storage');

const mmkvAdapter = {
  getItem: (name: string) => moodleStorage.getString(name) ?? null,
  setItem: (name: string, value: string) => moodleStorage.set(name, value),
  removeItem: (name: string) => moodleStorage.delete(name),
};

export interface MoodleCourseLink {
  courseId: number;
  fullname: string;
  shortname: string;
  /** ID do módulo `mod_attendance` (null se a matéria não usa presença no Moodle). */
  attendanceCmid?: number | null;
  /** ID do fórum de avisos (`type === 'news'`) do curso. */
  newsForumId?: number | null;
}

export interface MoodleSubjectGrades {
  /** Curso do Moodle de onde vieram as avaliações (pode mudar quando o do semestre aparece). */
  courseId?: number;
  overviewGrade: string | null;
  rawGrade: string | null;
  /** Escala do total do curso; ausente = 10. */
  courseGradeMax?: number;
  items: MoodleGradeItem[];
  groups?: MoodleGradeGroup[];
  isFinal?: boolean;
  passed?: boolean | null;
  updatedAt: number;
}

interface MoodleState {
  isConnected: boolean;
  moodleUserId: number | null;
  /** Preenchido apenas quando o aluno já tinha um token temporário (ex.: app oficial). */
  tokenValidUntil: string | null;
  /** true se o token salvo foi recusado pelo Moodle (`invalidtoken`). */
  tokenExpired: boolean;
  lastSyncedAt: number | null;
  /**
   * Fim do último sync em primeiro plano (o único que roda a virada de semestre), com
   * sucesso ou não. O de segundo plano é `lightweight` e não conta: o aviso do CAGR
   * espera por este.
   */
  lastReconciledAt: number | null;
  isSyncing: boolean;
  /** URL permanente do iCal do Moodle (não expira). */
  icalUrl: string | null;
  /** Se true, eventos futuros do Moodle entram automaticamente na Agenda pessoal. */
  autoSyncCalendar: boolean;
  /** Todos os cursos do aluno retornados pelo Moodle (inclusive semestres anteriores). */
  allCourses: MoodleCourse[];
  coursesBySubjectId: Record<string, MoodleCourseLink>;
  gradesBySubjectId: Record<string, MoodleSubjectGrades>;
  attendanceBySubjectId: Record<string, MoodleAttendanceSummary>;
  announcementsBySubjectId: Record<string, MoodleAnnouncement[]>;
  activitiesBySubjectId: Record<string, MoodleActivity[]>;
  materialsBySubjectId: Record<string, MoodleMaterialTopic[]>;
  /** Fingerprints das últimas notas vistas por matéria (para alertar nota nova). */
  knownGradeFingerprints: Record<string, string>;
  /** `externalId`s de atividades do Moodle removidas manualmente da agenda pelo aluno. */
  dismissedActivityIds: string[];
  /** Avisos já lidos por matéria: somem da tela da matéria e ficam só no histórico. */
  readAnnouncementIds: Record<string, number[]>;

  setConnection: (info: { moodleUserId?: number | null; tokenValidUntil?: string | null }) => void;
  setTokenExpired: (expired: boolean) => void;
  setIsSyncing: (syncing: boolean) => void;
  setLastSyncedAt: (ts: number) => void;
  setLastReconciledAt: (ts: number) => void;
  setIcalUrl: (url: string | null) => void;
  setAutoSyncCalendar: (enabled: boolean) => void;
  setAllCourses: (courses: MoodleCourse[]) => void;
  setCoursesBySubjectId: (map: Record<string, MoodleCourseLink>) => void;
  setSubjectCourseMeta: (
    subjectId: string,
    patch: Partial<Pick<MoodleCourseLink, 'attendanceCmid' | 'newsForumId'>>
  ) => void;
  setSubjectGrades: (subjectId: string, grades: MoodleSubjectGrades) => void;
  setSubjectOverviewGrades: (
    updates: Record<
      string,
      { overviewGrade: string | null; rawGrade: string | null; courseId?: number }
    >
  ) => void;
  setSubjectAttendance: (subjectId: string, summary: MoodleAttendanceSummary) => void;
  setSubjectAnnouncements: (subjectId: string, items: MoodleAnnouncement[]) => void;
  setSubjectActivities: (subjectId: string, items: MoodleActivity[]) => void;
  setSubjectMaterials: (subjectId: string, topics: MoodleMaterialTopic[]) => void;
  setKnownGradeFingerprint: (subjectId: string, fingerprint: string) => void;
  dismissActivity: (externalId: string) => void;
  markAnnouncementsRead: (subjectId: string, ids: number[]) => void;
  markAnnouncementUnread: (subjectId: string, id: number) => void;
  /** Virada de semestre: apaga o que era por matéria do semestre anterior. */
  clearSemesterCaches: () => void;
  clearMoodle: () => Promise<void>;
}

const initialState = {
  isConnected: false,
  moodleUserId: null as number | null,
  tokenValidUntil: null as string | null,
  tokenExpired: false,
  lastSyncedAt: null as number | null,
  lastReconciledAt: null as number | null,
  isSyncing: false,
  icalUrl: null as string | null,
  autoSyncCalendar: true,
  allCourses: [] as MoodleCourse[],
  coursesBySubjectId: {} as Record<string, MoodleCourseLink>,
  gradesBySubjectId: {} as Record<string, MoodleSubjectGrades>,
  attendanceBySubjectId: {} as Record<string, MoodleAttendanceSummary>,
  announcementsBySubjectId: {} as Record<string, MoodleAnnouncement[]>,
  activitiesBySubjectId: {} as Record<string, MoodleActivity[]>,
  materialsBySubjectId: {} as Record<string, MoodleMaterialTopic[]>,
  knownGradeFingerprints: {} as Record<string, string>,
  dismissedActivityIds: [] as string[],
  readAnnouncementIds: {} as Record<string, number[]>,
};

export const useMoodleStore = create<MoodleState>()(
  persist(
    (set) => ({
      ...initialState,

      setConnection: ({ moodleUserId, tokenValidUntil }) =>
        set((state) => ({
          isConnected: true,
          tokenExpired: false,
          moodleUserId: moodleUserId !== undefined ? moodleUserId : state.moodleUserId,
          tokenValidUntil: tokenValidUntil !== undefined ? tokenValidUntil : state.tokenValidUntil,
        })),

      clearSemesterCaches: () =>
        set({
          coursesBySubjectId: {},
          gradesBySubjectId: {},
          attendanceBySubjectId: {},
          announcementsBySubjectId: {},
          activitiesBySubjectId: {},
          materialsBySubjectId: {},
          knownGradeFingerprints: {},
          readAnnouncementIds: {},
        }),

      setTokenExpired: (tokenExpired) => set({ tokenExpired }),
      setIsSyncing: (isSyncing) => set({ isSyncing }),
      setLastSyncedAt: (lastSyncedAt) => set({ lastSyncedAt }),
      setLastReconciledAt: (lastReconciledAt) => set({ lastReconciledAt }),
      setIcalUrl: (icalUrl) => set({ icalUrl }),
      setAutoSyncCalendar: (autoSyncCalendar) => set({ autoSyncCalendar }),
      setAllCourses: (allCourses) => set({ allCourses }),

      setCoursesBySubjectId: (coursesBySubjectId) =>
        set((state) => {
          const merged: Record<string, MoodleCourseLink> = {};
          for (const [subjectId, link] of Object.entries(coursesBySubjectId)) {
            const prev = state.coursesBySubjectId[subjectId];
            merged[subjectId] =
              prev && prev.courseId === link.courseId
                ? {
                    ...link,
                    attendanceCmid: prev.attendanceCmid,
                    newsForumId: prev.newsForumId,
                  }
                : link;
          }
          return { coursesBySubjectId: merged };
        }),

      setSubjectCourseMeta: (subjectId, patch) =>
        set((state) => {
          const prev = state.coursesBySubjectId[subjectId];
          if (!prev) return state;
          return {
            coursesBySubjectId: {
              ...state.coursesBySubjectId,
              [subjectId]: { ...prev, ...patch },
            },
          };
        }),

      setSubjectGrades: (subjectId, grades) =>
        set((state) => ({
          gradesBySubjectId: {
            ...state.gradesBySubjectId,
            [subjectId]: grades,
          },
        })),

      setSubjectOverviewGrades: (updates) =>
        set((state) => {
          const next = { ...state.gradesBySubjectId };
          const now = Date.now();
          for (const [subjectId, data] of Object.entries(updates)) {
            const stored = next[subjectId];
            // Curso trocou (o do semestre passado deu lugar ao atual): as avaliações
            // guardadas são do outro curso e não podem se misturar com a média nova.
            const prev =
              stored &&
              (data.courseId === undefined ||
                stored.courseId === undefined ||
                stored.courseId === data.courseId)
                ? stored
                : undefined;
            next[subjectId] = {
              courseId: data.courseId ?? prev?.courseId,
              overviewGrade: data.overviewGrade,
              rawGrade: data.rawGrade,
              courseGradeMax: prev?.courseGradeMax,
              items: prev?.items ?? [],
              groups: prev?.groups,
              isFinal: prev?.isFinal,
              passed: prev?.passed,
              updatedAt: now,
            };
          }
          return { gradesBySubjectId: next };
        }),

      setSubjectAttendance: (subjectId, summary) =>
        set((state) => ({
          attendanceBySubjectId: {
            ...state.attendanceBySubjectId,
            [subjectId]: summary,
          },
        })),

      setSubjectAnnouncements: (subjectId, items) =>
        set((state) => {
          // Esquece leituras de avisos que o Moodle não devolve mais (lista não cresce sem fim).
          const current = new Set(items.map((item) => item.id));
          const read = state.readAnnouncementIds[subjectId];
          return {
            announcementsBySubjectId: {
              ...state.announcementsBySubjectId,
              [subjectId]: items,
            },
            ...(read
              ? {
                  readAnnouncementIds: {
                    ...state.readAnnouncementIds,
                    [subjectId]: read.filter((id) => current.has(id)),
                  },
                }
              : null),
          };
        }),

      setSubjectActivities: (subjectId, items) =>
        set((state) => ({
          activitiesBySubjectId: {
            ...state.activitiesBySubjectId,
            [subjectId]: items,
          },
        })),

      setSubjectMaterials: (subjectId, topics) =>
        set((state) => ({
          materialsBySubjectId: {
            ...state.materialsBySubjectId,
            [subjectId]: topics,
          },
        })),

      setKnownGradeFingerprint: (subjectId, fingerprint) =>
        set((state) => ({
          knownGradeFingerprints: {
            ...state.knownGradeFingerprints,
            [subjectId]: fingerprint,
          },
        })),

      dismissActivity: (externalId) =>
        set((state) =>
          state.dismissedActivityIds.includes(externalId)
            ? state
            : { dismissedActivityIds: [...state.dismissedActivityIds, externalId] }
        ),

      markAnnouncementsRead: (subjectId, ids) =>
        set((state) => {
          const read = state.readAnnouncementIds[subjectId] ?? [];
          const next = [...new Set([...read, ...ids])];
          return next.length === read.length
            ? state
            : { readAnnouncementIds: { ...state.readAnnouncementIds, [subjectId]: next } };
        }),

      markAnnouncementUnread: (subjectId, id) =>
        set((state) => ({
          readAnnouncementIds: {
            ...state.readAnnouncementIds,
            [subjectId]: (state.readAnnouncementIds[subjectId] ?? []).filter((r) => r !== id),
          },
        })),

      clearMoodle: async () => {
        await saveMoodleToken(null);
        set(initialState);
      },
    }),
    {
      name: 'moodle-storage',
      storage: createJSONStorage(() => mmkvAdapter),
      partialize: (state) => ({
        isConnected: state.isConnected,
        moodleUserId: state.moodleUserId,
        tokenValidUntil: state.tokenValidUntil,
        tokenExpired: state.tokenExpired,
        lastSyncedAt: state.lastSyncedAt,
        lastReconciledAt: state.lastReconciledAt,
        autoSyncCalendar: state.autoSyncCalendar,
        allCourses: state.allCourses,
        coursesBySubjectId: state.coursesBySubjectId,
        gradesBySubjectId: state.gradesBySubjectId,
        attendanceBySubjectId: state.attendanceBySubjectId,
        announcementsBySubjectId: state.announcementsBySubjectId,
        activitiesBySubjectId: state.activitiesBySubjectId,
        materialsBySubjectId: state.materialsBySubjectId,
        knownGradeFingerprints: state.knownGradeFingerprints,
        dismissedActivityIds: state.dismissedActivityIds,
        readAnnouncementIds: state.readAnnouncementIds,
      }),
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        // Limpa credenciais legadas (`icalUrl` e `?token=` em materiais) já gravadas em disco.
        if (state.icalUrl) state.setIcalUrl(null);
        for (const [subjectId, topics] of Object.entries(state.materialsBySubjectId)) {
          let dirty = false;
          const cleaned = topics.map((topic) => ({
            ...topic,
            items: topic.items.map((item) => {
              const url = stripMoodleTokenFromUrl(item.url);
              if (url !== item.url) dirty = true;
              return url === item.url ? item : { ...item, url };
            }),
          }));
          if (dirty) state.setSubjectMaterials(subjectId, cleaned);
        }
      },
    }
  )
);

// O store abriu vazio porque o keychain não respondeu: relê o que estava em disco.
moodleStorage.onLateOpen(() => {
  Promise.resolve(useMoodleStore.persist.rehydrate()).catch(() => {});
});

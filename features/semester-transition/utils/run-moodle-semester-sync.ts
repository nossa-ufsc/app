import type { AcademicCalendar, Campus } from '@/types';
import { api } from '@/convex/_generated/api';
import { convex, isConvexConfigured } from '@/utils/convex';
import { selectCalendarCampus, useEnvironmentStore } from '@/utils/use-environment-store';
import { rebuildSchedule } from '@/utils/use-rebuild-schedule';
import { getBundledAcademicCalendar } from '@/features/calendar/utils/academic-calendar';
import { fetchAcademicCalendar } from '@/features/calendar/utils/fetch-academic-calendar';
import { useGradePlanStore } from '@/features/grades/hooks/use-grade-plan-store';
import {
  getMoodleCourseUserGroups,
  getMoodleUserCourseCode,
  type MoodleCourse,
} from '@/features/moodle/api/moodle-client';
import { useMoodleStore } from '@/features/moodle/hooks/use-moodle-store';
import { useSemesterTransitionStore } from '../hooks/use-semester-transition-store';
import {
  parseCourse,
  reconcileMoodleSemester,
  type CatalogOfferingLike,
  type MoodleUserGroup,
  type ReconcileResult,
  type ScheduleSource,
} from './reconcile-moodle-semester';

/**
 * Liga o motor puro (`reconcile-moodle-semester.ts`) ao sync do Moodle: busca calendário,
 * catálogo e grupos só quando há algo a decidir, aplica o resultado nos stores e atualiza
 * as matrículas no Convex. O token do Moodle fica no aparelho; o Convex só recebe código +
 * turma, validados contra o catálogo.
 */

const MAX_CATALOG_ITEMS = 30;
const ENROLL_MAX_SUBJECTS = 15;

const upper = (value: string) => value.trim().toUpperCase();
const toSemesterKey = (semester: number) => `${Math.floor(semester / 10)}.${semester % 10}`;

/** Contas antigas não têm `scheduleSource`: a grade salva veio do CAGR. */
const effectiveScheduleSource = (): ScheduleSource | null => {
  const env = useEnvironmentStore.getState();
  if (env.scheduleSource) return env.scheduleSource;
  if (env.semester !== null && env.user?.cagrLinked !== false) {
    return { semester: env.semester, source: 'cagr' };
  }
  return null;
};

const loadCalendars = async (semesters: number[], campus: Campus | null) => {
  if (!campus) return [];
  const calendars = await Promise.all(
    [...new Set(semesters)].map(async (semester) => {
      const key = toSemesterKey(semester);
      try {
        return (
          (await fetchAcademicCalendar(key, campus)) ?? getBundledAcademicCalendar(key, campus)
        );
      } catch {
        return getBundledAcademicCalendar(key, campus);
      }
    })
  );
  return calendars.filter((c): c is AcademicCalendar => !!c);
};

/** Todas as turmas de cada disciplina no semestre; null se o catálogo não respondeu. */
const loadCatalog = async (
  semester: number,
  codes: string[]
): Promise<Record<string, CatalogOfferingLike[]> | null> => {
  if (!isConvexConfigured || codes.length === 0) return null;
  try {
    const resolved = await convex.query(api.courseCatalog.resolveBatch, {
      semester,
      items: codes.slice(0, MAX_CATALOG_ITEMS).map((subjectCode) => ({ subjectCode })),
    });
    const byCode: Record<string, CatalogOfferingLike[]> = {};
    for (const item of resolved) {
      byCode[item.subjectCode] = item.match ? [item.match] : item.candidates;
    }
    return byCode;
  } catch {
    return null;
  }
};

/**
 * Roda depois de o sync buscar os cursos do Moodle. Devolve o resultado do motor (ou
 * null quando nem valia a pena consultar nada).
 */
export async function runMoodleSemesterSync(
  token: string,
  userId: number,
  courses: MoodleCourse[]
): Promise<ReconcileResult | null> {
  const env = useEnvironmentStore.getState();
  const startingSubjects = env.subjects ?? [];
  const current = env.semester;
  const scheduleSource = effectiveScheduleSource();

  // Pré-checagem sem rede: a maioria dos syncs não tem nada a decidir.
  const parsed = courses.map(parseCourse).filter((c) => c !== null);
  if (parsed.length === 0) return null;
  const target = Math.max(...parsed.map((c) => c.semester));
  if (current !== null && target < current) return null;
  if (scheduleSource?.source === 'cagr' && scheduleSource.semester >= target) return null;
  const targetCourses = parsed.filter((c) => c.semester === target);
  if (current === target) {
    const codes = new Set(startingSubjects.map((s) => upper(s.code)));
    const hasNew = targetCourses.some((c) => !codes.has(c.code));
    const hasPending = startingSubjects.some(
      (s) => s.needsCatalogHydration || s.pendingClassGroupOptions?.length
    );
    if (!hasNew && !hasPending) return null;
  }

  const grouped = targetCourses.filter((c) => c.classGroups.length > 1);
  // Também as que esperam o catálogo mas cujo curso sumiu do Moodle (sala ocultada).
  const awaitingCodes =
    current === target
      ? startingSubjects.filter((s) => s.needsCatalogHydration).map((s) => upper(s.code))
      : [];
  const codes = [...new Set([...targetCourses.map((c) => c.code), ...awaitingCodes])];
  const [calendars, catalogByCode, groupEntries, userCourseCode] = await Promise.all([
    loadCalendars(current !== null ? [current, target] : [target], selectCalendarCampus(env)),
    loadCatalog(target, codes),
    Promise.all(
      grouped.map(
        async (c) =>
          [
            c.course.id,
            await getMoodleCourseUserGroups(token, c.course.id, userId).catch(
              () => [] as MoodleUserGroup[]
            ),
          ] as const
      )
    ),
    grouped.length > 0 ? getMoodleUserCourseCode(token, userId).catch(() => null) : null,
  ]);

  const result = reconcileMoodleSemester({
    now: new Date(),
    currentSemester: current,
    subjects: startingSubjects,
    courses,
    calendars,
    scheduleSource,
    catalogByCode,
    userCourseCode,
    userGroupsByCourseId: Object.fromEntries(groupEntries),
  });
  if (result.kind === 'skip') return result;

  // A pessoa mexeu na grade enquanto buscávamos (ou o CAGR acabou de importar): não
  // aplica por cima; o próximo sync decide de novo com a grade nova.
  const latest = useEnvironmentStore.getState();
  if (latest.subjects !== env.subjects || latest.semester !== current) return null;

  const addedNames = result.subjects.filter((s) => result.added.includes(s.id)).map((s) => s.name);

  if (result.kind === 'transition') {
    useMoodleStore.getState().clearSemesterCaches();
    latest.setSemester(result.targetSemester);
    latest.setScheduleSource({ semester: result.targetSemester, source: 'moodle' });
    useGradePlanStore.getState().onSemester(result.targetSemester);
  }
  latest.setSubjects(result.subjects);
  await rebuildSchedule(result.subjects);

  if (result.kind === 'transition' || addedNames.length > 0) {
    useSemesterTransitionStore.getState().recordAutoSync({
      semester: result.targetSemester,
      kind: result.kind,
      added: addedNames,
    });
  }
  syncCatalogEnrollments().catch(() => {});
  return result;
}

/**
 * Matrículas no Convex (salas de matéria, colegas de turma) para a grade que o Moodle
 * montou. Grade do CAGR não passa por aqui: o servidor já recebe a matrícula oficial.
 */
export async function syncCatalogEnrollments(): Promise<void> {
  const env = useEnvironmentStore.getState();
  if (!isConvexConfigured || !env.isAuthenticated || env.isGuest) return;
  const source = env.scheduleSource;
  if (source?.source !== 'moodle' || source.semester !== env.semester) return;
  const subjects = (env.subjects ?? [])
    .filter(
      (s) =>
        !s.manual &&
        !s.pendingClassGroupOptions?.length &&
        s.classGroup.trim() &&
        /^[A-Z]{3}\d{4}$/.test(upper(s.code))
    )
    .slice(0, ENROLL_MAX_SUBJECTS)
    .map((s) => ({ code: upper(s.code), classGroup: upper(s.classGroup) }));
  if (subjects.length === 0) return;
  await convex.mutation(api.courseCatalog.syncEnrollmentsFromCatalog, {
    semester: source.semester,
    subjects,
  });
}

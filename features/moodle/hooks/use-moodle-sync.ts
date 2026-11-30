import { useEffect } from 'react';
import { AppState } from 'react-native';
import { api } from '@/convex/_generated/api';
import { convex, isConvexConfigured } from '@/utils/convex';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import {
  extractMoodleCourseMaterials,
  getMoodleActionEvents,
  getMoodleAssignments,
  getMoodleAttendanceSummary,
  getMoodleCalendarExportUrl,
  getMoodleCourseContents,
  getMoodleCourseForums,
  getMoodleCourses,
  getMoodleForumDiscussions,
  getMoodleGradesReport,
  getMoodleOverviewGrades,
  getMoodleSiteInfo,
  getMoodleSubmissionStatus,
  isInvalidTokenError,
  type MoodleActionEvent,
  type MoodleActivity,
  type MoodleAssignment,
} from '../api/moodle-client';
import { getMoodleToken } from '../storage/moodle-token';
import { matchSubjectsToMoodleCourses } from '../utils/match-course';
import { syncMoodleActivitiesToCalendar } from '../utils/sync-calendar';
import { syncGradeFingerprintAndMaybeNotify } from '../utils/grade-alerts';
import { registerMoodleBackgroundSync } from '../tasks/background-sync';
import { runMoodleSemesterSync } from '@/features/semester-transition/utils/run-moodle-semester-sync';
import { useMoodleStore, type MoodleCourseLink } from './use-moodle-store';

/** Intervalo mínimo entre syncs globais automáticos em foreground (30 min). */
const SYNC_THROTTLE_MS = 30 * 60 * 1000;

let inFlightSync: Promise<void> | null = null;

async function ensureMoodleUserId(token: string): Promise<number> {
  const existing = useMoodleStore.getState().moodleUserId;
  if (existing) return existing;
  const info = await getMoodleSiteInfo(token);
  useMoodleStore.getState().setConnection({ moodleUserId: info.userid });
  return info.userid;
}

const inferActivityType = (
  modulename: string | undefined,
  title: string
): 'exam' | 'assignment' | 'task' => {
  const lower = title.toLowerCase();
  if (
    modulename === 'quiz' ||
    /\b(prova|p1|p2|p3|exame|rec|recupera[cç][aã]o|avalia[cç][aã]o|teste)\b/i.test(lower)
  ) {
    return 'exam';
  }
  if (modulename === 'assign' || /\b(trabalho|entrega|relat[oó]rio|semin[aá]rio|projeto)\b/i.test(lower)) {
    return 'assignment';
  }
  return 'task';
};

/**
 * Mescla `action_events` e `mod_assign` num conjunto único de `MoodleActivity[]` por curso,
 * sem duplicar tarefas que aparecem nos dois endpoints.
 */
function buildCourseActivities(
  courseId: number,
  events: MoodleActionEvent[],
  assignments: MoodleAssignment[],
  prevActivities: MoodleActivity[]
): MoodleActivity[] {
  const now = Date.now();
  const prevByExt = new Map(prevActivities.map((a) => [a.externalId, a]));
  const byKey = new Map<string, MoodleActivity>();

  for (const assign of assignments) {
    if (assign.course !== courseId || !assign.duedate) continue;
    const dueMs = assign.duedate * 1000;
    const externalId = `moodle:${courseId}:assign:${assign.id}`;
    const prev = prevByExt.get(externalId);
    const status: MoodleActivity['status'] =
      prev?.status === 'submitted'
        ? 'submitted'
        : dueMs < now
          ? 'overdue'
          : 'pending';
    byKey.set(`assign:${assign.id}`, {
      externalId,
      courseId,
      cmid: assign.cmid,
      assignmentId: assign.id,
      title: assign.name,
      type: inferActivityType('assign', assign.name),
      dueDate: dueMs,
      status,
    });
  }

  for (const ev of events) {
    if (ev.course?.id !== courseId || !ev.timestart) continue;
    // Se já veio em `mod_assign`, apenas enriquece a URL sem duplicar.
    if (ev.modulename === 'assign' && ev.instance && byKey.has(`assign:${ev.instance}`)) {
      const existing = byKey.get(`assign:${ev.instance}`)!;
      if (ev.url && !existing.url) {
        existing.url = ev.url;
      }
      continue;
    }
    const dueMs = ev.timestart * 1000;
    const kind = ev.modulename ?? 'event';
    const externalId = `moodle:${courseId}:${kind}:${ev.instance ?? ev.id}`;
    const prev = prevByExt.get(externalId);
    byKey.set(`event:${ev.id}`, {
      externalId,
      courseId,
      title: ev.name,
      type: inferActivityType(ev.modulename, ev.name),
      dueDate: dueMs,
      url: ev.url,
      status: prev?.status === 'submitted' ? 'submitted' : dueMs < now ? 'overdue' : 'pending',
    });
  }

  return Array.from(byKey.values()).sort((a, b) => a.dueDate - b.dueDate);
}

/**
 * Sincronização global completa do Moodle (100% client-side, usando o token do SecureStore):
 * - Mapeia as matérias do CAGR para os cursos do Moodle;
 * - Atualiza médias gerais (`gradereport_overview_get_course_grades`) + alerta local de nota nova;
 * - Coleta atividades/entregas, sincroniza com a Agenda pessoal (dedup) e envia eventos públicos
 *   para a sala da turma no Convex (efeito rede + push da turma, sem nunca enviar o token);
 * - Coleta os avisos recentes do fórum `news` de cada matéria;
 * - Atualiza presença (`mod_attendance`) das matérias com `attendanceCmid` conhecido.
 */
export async function syncMoodleOverview(
  options: { force?: boolean; notifyGrades?: boolean; lightweight?: boolean } = {}
): Promise<void> {
  if (inFlightSync) return inFlightSync;

  const state = useMoodleStore.getState();
  const env = useEnvironmentStore.getState();
  if (!env.isAuthenticated || env.isGuest) return;
  if (!state.isConnected && !(await getMoodleToken())) return;
  if (state.tokenExpired && !options.force) return;

  // O sync de segundo plano (lightweight) não roda a virada de semestre: em primeiro
  // plano, o throttle olha o último sync em primeiro plano.
  const lastRun = options.lightweight ? state.lastSyncedAt : state.lastReconciledAt;
  if (!options.force && lastRun !== null && Date.now() - lastRun < SYNC_THROTTLE_MS) {
    return;
  }

  const run = (async () => {
    const token = await getMoodleToken();
    if (!token) return;

    useMoodleStore.getState().setIsSyncing(true);
    try {
      const userId = await ensureMoodleUserId(token);

      const [courses, overviewGrades, actionEvents] = await Promise.all([
        getMoodleCourses(token, userId),
        getMoodleOverviewGrades(token, userId).catch(() => []),
        getMoodleActionEvents(token, Math.floor(Date.now() / 1000) - 7 * 86400, 60).catch(() => []),
      ]);

      useMoodleStore.getState().setAllCourses(courses);

      // Virada de semestre / matérias novas pelo Moodle + catálogo de turmas (só em
      // foreground: mexe na grade, na agenda e nos lembretes). Lê a grade de novo depois,
      // porque ela pode ter mudado.
      if (!options.lightweight) {
        try {
          await runMoodleSemesterSync(token, userId, courses);
        } catch (error) {
          console.warn('Moodle semester reconcile failed:', error);
        }
      }
      const subjects = useEnvironmentStore.getState().subjects ?? [];
      const currentSemester = useEnvironmentStore.getState().semester;

      // URL permanente do iCal (busca apenas uma vez).
      if (!useMoodleStore.getState().icalUrl) {
        getMoodleCalendarExportUrl(token, userId)
          .then((url) => {
            if (url) useMoodleStore.getState().setIcalUrl(url);
          })
          .catch(() => {});
      }

      const matched = matchSubjectsToMoodleCourses(subjects, courses, currentSemester);
      const courseLinks: Record<string, MoodleCourseLink> = {};
      for (const [subjectId, course] of Object.entries(matched)) {
        courseLinks[subjectId] = {
          courseId: course.id,
          fullname: course.fullname,
          shortname: course.shortname,
        };
      }
      useMoodleStore.getState().setCoursesBySubjectId(courseLinks);

      const mappedCourseIds = Array.from(
        new Set(Object.values(courseLinks).map((l) => l.courseId))
      );

      // 1) Médias gerais das matérias mapeadas (+ alerta local quando rodando em background).
      const gradeUpdates: Record<
        string,
        { overviewGrade: string | null; rawGrade: string | null; courseId: number }
      > = {};
      for (const [subjectId, link] of Object.entries(courseLinks)) {
        const g = overviewGrades.find((item) => item.courseid === link.courseId);
        if (g) {
          const formatted = g.grade && g.grade !== '-' ? g.grade : null;
          gradeUpdates[subjectId] = {
            overviewGrade: formatted,
            rawGrade: g.rawgrade,
            courseId: link.courseId,
          };
          const subj = subjects.find((s) => s.id === subjectId);
          if (subj && formatted) {
            const existingItems =
              useMoodleStore.getState().gradesBySubjectId[subjectId]?.items ?? [];
            syncGradeFingerprintAndMaybeNotify({
              subjectId,
              subjectName: subj.name,
              overviewGrade: formatted,
              items: existingItems,
              notify: Boolean(options.notifyGrades),
            }).catch(() => {});
          }
        }
      }
      if (Object.keys(gradeUpdates).length > 0) {
        useMoodleStore.getState().setSubjectOverviewGrades(gradeUpdates);
      }

      // 2) Atividades (`mod_assign` + `action_events`) + Fóruns de avisos (`news`) em paralelo.
      // Em modo `lightweight` (background task), pula a varredura de fóruns e presença para
      // fazer apenas 3–4 requests totais e ser gentil com os servidores da UFSC.
      const [assignments, forums] = await Promise.all([
        getMoodleAssignments(token, mappedCourseIds).catch(() => []),
        options.lightweight
          ? Promise.resolve([])
          : getMoodleCourseForums(token, mappedCourseIds).catch(() => []),
      ]);

      // Sincroniza atividades para store local, Agenda pessoal (dedup) e Convex (turma).
      await Promise.all(
        Object.entries(courseLinks).map(async ([subjectId, link]) => {
          const subject = subjects.find((s) => s.id === subjectId);
          if (!subject) return;

          const prev = useMoodleStore.getState().activitiesBySubjectId[subjectId] ?? [];
          const activities = buildCourseActivities(link.courseId, actionEvents, assignments, prev);
          useMoodleStore.getState().setSubjectActivities(subjectId, activities);

          if (activities.length > 0) {
            syncMoodleActivitiesToCalendar(subject, activities);

            // Efeito rede: envia apenas eventos públicos da turma para o Convex (sem token).
            if (isConvexConfigured) {
              const futureOrRecent = activities.filter(
                (a) => a.dueDate >= Date.now() - 7 * 86400 * 1000
              );
              if (futureOrRecent.length > 0) {
                convex
                  .mutation(api.classrooms.syncMoodleDeadlines, {
                    subjectCode: subject.code,
                    items: futureOrRecent.map((a) => ({
                      externalId: a.externalId,
                      title: a.title,
                      type: a.type,
                      date: new Date(a.dueDate).toISOString(),
                      description: a.description,
                      url: a.url,
                    })),
                  })
                  .catch(() => {});
              }
            }
          }

          // Fórum de avisos (`type === 'news'`) da matéria.
          const newsForum = forums.find((f) => f.course === link.courseId && f.type === 'news');
          if (newsForum) {
            useMoodleStore.getState().setSubjectCourseMeta(subjectId, {
              newsForumId: newsForum.id,
            });
            try {
              const discussions = await getMoodleForumDiscussions(token, newsForum.id, 5);
              useMoodleStore.getState().setSubjectAnnouncements(subjectId, discussions);
            } catch {
              // Ignora erro pontual de fórum.
            }
          }
        })
      );

      // 3) Atualiza presença das matérias cujo `attendanceCmid` já é conhecido (apenas em foreground).
      if (!options.lightweight) {
        const latestLinks = useMoodleStore.getState().coursesBySubjectId;
        await Promise.all(
          Object.entries(latestLinks).map(async ([subjectId, link]) => {
            if (!link.attendanceCmid) return;
            try {
              const summary = await getMoodleAttendanceSummary(
                token,
                link.courseId,
                link.attendanceCmid
              );
              if (summary) {
                useMoodleStore.getState().setSubjectAttendance(subjectId, summary);
              }
            } catch {
              // Falha pontual de uma matéria não aborta o sync das outras.
            }
          })
        );
      }

      useMoodleStore.getState().setTokenExpired(false);
      useMoodleStore.getState().setLastSyncedAt(Date.now());
    } catch (error) {
      if (isInvalidTokenError(error)) {
        useMoodleStore.getState().setTokenExpired(true);
      } else {
        console.warn('Moodle overview sync failed:', error);
      }
    } finally {
      if (!options.lightweight) useMoodleStore.getState().setLastReconciledAt(Date.now());
      useMoodleStore.getState().setIsSyncing(false);
    }
  })();

  inFlightSync = run;
  try {
    await run;
  } finally {
    inFlightSync = null;
  }
}

/**
 * Busca todos os detalhes de uma matéria específica ao abrir a tela de detalhes:
 * - Notas por avaliação + feedback (`gradereport_user_get_grade_items`);
 * - Presença oficial (`mod_attendance`) + Materiais/arquivos (`core_course_get_contents`);
 * - Avisos do professor (`mod_forum_get_forum_discussions`);
 * - Status de entrega das tarefas (`mod_assign_get_submission_status`).
 */
export async function syncMoodleSubjectDetails(subjectId: string): Promise<void> {
  const token = await getMoodleToken();
  if (!token) return;

  const store = useMoodleStore.getState();
  if (store.tokenExpired) return;

  let link = store.coursesBySubjectId[subjectId];
  if (!link) {
    await syncMoodleOverview({ force: true });
    link = useMoodleStore.getState().coursesBySubjectId[subjectId];
    if (!link) return;
  }

  try {
    const userId = await ensureMoodleUserId(token);

    // 1) Notas hierárquicas (categorias/grupos + pesos reais + subtotais + feedback).
    const gradesPromise = getMoodleGradesReport(token, link.courseId, userId)
      .then(async (report) => {
        // Resposta chegou depois de desconectar, sair da conta ou trocar de curso: descarta.
        const current = useMoodleStore.getState();
        if (
          !current.isConnected ||
          current.coursesBySubjectId[subjectId]?.courseId !== link.courseId
        )
          return;
        const stored = current.gradesBySubjectId[subjectId];
        // A média de outro curso (o do semestre passado, antes do atual existir) não serve.
        const prev =
          stored && (stored.courseId === undefined || stored.courseId === link.courseId)
            ? stored
            : undefined;
        const grades = {
          courseId: link.courseId,
          overviewGrade: report.overviewGrade ?? prev?.overviewGrade ?? null,
          rawGrade: report.rawGrade ?? prev?.rawGrade ?? null,
          courseGradeMax: report.courseGradeMax,
          items: report.items,
          groups: report.groups,
          isFinal: report.isFinal,
          passed: report.passed,
          updatedAt: Date.now(),
        };
        useMoodleStore.getState().setSubjectGrades(subjectId, grades);
        // Só aqui, em primeiro plano e com uma resposta de verdade do Moodle: nota que o
        // professor lançou substitui a que a pessoa tinha posto à mão. Import tardio pra a
        // tarefa em segundo plano (que importa este arquivo) nem carregar o store das notas.
        const { reconcileSubjectGradePlan } =
          await import('@/features/grades/hooks/use-grade-plan-store');
        reconcileSubjectGradePlan(subjectId, grades);
      })
      .catch(() => {});

    // 2) Conteúdos da disciplina → Materiais + descoberta/atualização de `mod_attendance`.
    const contentsPromise = getMoodleCourseContents(token, link.courseId)
      .then(async (sections) => {
        const materials = extractMoodleCourseMaterials(sections, token);
        useMoodleStore.getState().setSubjectMaterials(subjectId, materials);

        const attendanceMod = sections
          .flatMap((s) => s.modules ?? [])
          .find((m) => m.modname === 'attendance');
        const cmid = attendanceMod?.id ?? null;
        useMoodleStore.getState().setSubjectCourseMeta(subjectId, { attendanceCmid: cmid });

        if (cmid) {
          const summary = await getMoodleAttendanceSummary(token, link.courseId, cmid);
          if (summary) {
            useMoodleStore.getState().setSubjectAttendance(subjectId, summary);
          }
        }
      })
      .catch(() => {});

    // 3) Avisos do fórum `news`.
    const announcementsPromise = (async () => {
      let forumId = link.newsForumId;
      if (forumId === undefined) {
        const forums = await getMoodleCourseForums(token, [link.courseId]);
        const newsForum = forums.find((f) => f.type === 'news');
        forumId = newsForum?.id ?? null;
        useMoodleStore.getState().setSubjectCourseMeta(subjectId, { newsForumId: forumId });
      }
      if (forumId) {
        const discussions = await getMoodleForumDiscussions(token, forumId, 10);
        useMoodleStore.getState().setSubjectAnnouncements(subjectId, discussions);
      }
    })().catch(() => {});

    // 4) Status de entrega (`Entregue` / `Pendente`) das tarefas da matéria.
    const submissionsPromise = (async () => {
      const currentActivities =
        useMoodleStore.getState().activitiesBySubjectId[subjectId] ?? [];
      const withAssign = currentActivities.filter((a) => Boolean(a.assignmentId)).slice(0, 10);
      if (withAssign.length === 0) return;

      const updated = await Promise.all(
        currentActivities.map(async (act) => {
          if (!act.assignmentId) return act;
          try {
            const sub = await getMoodleSubmissionStatus(token, act.assignmentId);
            if (sub.status === 'submitted') {
              return { ...act, status: 'submitted' as const };
            }
          } catch {
            // Mantém status anterior em caso de erro.
          }
          return act;
        })
      );
      useMoodleStore.getState().setSubjectActivities(subjectId, updated);
    })().catch(() => {});

    await Promise.all([
      gradesPromise,
      contentsPromise,
      announcementsPromise,
      submissionsPromise,
    ]);
  } catch (error) {
    if (isInvalidTokenError(error)) {
      useMoodleStore.getState().setTokenExpired(true);
    } else {
      console.warn('Moodle subject details sync failed:', error);
    }
  }
}

/**
 * Hook global montado no `AppLayout`: sincroniza o Moodle silenciosamente ao abrir
 * o app e quando volta para o foreground (respeitando throttle de 30 min).
 */
export function useMoodleSync() {
  const isAuthenticated = useEnvironmentStore((s) => s.isAuthenticated);
  const isGuest = useEnvironmentStore((s) => s.isGuest);
  const isConnected = useMoodleStore((s) => s.isConnected);

  // Sem matérias também sincroniza: quem não tem CAGR (pós) ou ainda não montou a grade
  // recebe as matérias do Moodle pelo motor da virada de semestre.
  useEffect(() => {
    if (!isAuthenticated || isGuest || !isConnected) return;

    syncMoodleOverview();
    registerMoodleBackgroundSync();

    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        syncMoodleOverview();
      }
    });
    return () => sub.remove();
  }, [isAuthenticated, isGuest, isConnected]);
}

import { AbsenceEntry } from '@/types';
import { generateRandomId } from '@/utils/generate-random-id';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { useSemesterPlan } from '@/features/calendar/hooks/use-semester-plan';
import { countSemesterClasses } from '@/features/calendar/utils/academic-calendar';
import { useMoodleStore } from '@/features/moodle/hooks/use-moodle-store';

/**
 * Quão perto do limite de faltas: `high` com menos de 15% das faltas permitidas
 * sobrando, `medium` com menos de 40%. Mesma régua no card da Home e nos detalhes.
 */
export const getAbsenceRisk = (remaining: number, max: number) =>
  remaining < Math.ceil(max * 0.15) ? 'high' : remaining < Math.ceil(max * 0.4) ? 'medium' : 'low';

export const useSubjectAbsence = (subjectId: string) => {
  const subjects = useEnvironmentStore((state) => state.subjects);
  const setSubjects = useEnvironmentStore((state) => state.setSubjects);
  const moodleAttendance = useMoodleStore((state) => state.attendanceBySubjectId[subjectId]);
  const plan = useSemesterPlan();
  const subject = subjects?.find((s) => s.id === subjectId);

  const estimatedTotalClasses = subject ? countSemesterClasses(subject, plan) : 0;
  const absences = subject?.absences ?? [];
  const manualAbsences = absences.reduce((sum, entry) => sum + entry.count, 0);

  // Quando a matéria possui `mod_attendance` no Moodle, usamos o total/faltas oficiais
  // como fonte principal e tratamos os lançamentos manuais como pendentes de lançamento.
  const hasMoodleAttendance = Boolean(moodleAttendance && moodleAttendance.sessionsTotal > 0);
  const moodleTotalPoints =
    moodleAttendance?.maxPossibleTotal ??
    (moodleAttendance && moodleAttendance.sessionsTotal > 0
      ? moodleAttendance.pointsCompletedMax > 0 && moodleAttendance.sessionsCompleted > 0
        ? Math.round(
            (moodleAttendance.pointsCompletedMax / moodleAttendance.sessionsCompleted) *
              moodleAttendance.sessionsTotal
          )
        : moodleAttendance.sessionsTotal
      : 0);

  const totalClasses =
    hasMoodleAttendance && moodleTotalPoints > 0 ? moodleTotalPoints : estimatedTotalClasses;
  const maxAbsences = Math.floor(totalClasses * 0.25);
  const officialAbsences = hasMoodleAttendance ? (moodleAttendance?.missedPoints ?? 0) : 0;
  const totalAbsences = hasMoodleAttendance ? officialAbsences + manualAbsences : manualAbsences;
  const remainingAbsences = Math.max(0, maxAbsences - totalAbsences);

  // As escritas leem o estado atual, não o da renderização: um action sheet chama
  // a ação só depois de fechar, e outra mudança pode ter entrado nesse meio tempo.
  const addAbsence = async (date: Date, numberOfAbsences = 1, isManual = false) => {
    const subjects = useEnvironmentStore.getState().subjects;
    if (!subjects?.some((s) => s.id === subjectId)) return;

    const newEntry: AbsenceEntry = {
      id: generateRandomId(),
      date: date.toDateString(),
      count: numberOfAbsences,
      isManual,
    };

    const updatedSubjects = subjects.map((s) => {
      if (s.id === subjectId) {
        return {
          ...s,
          absences: [...(s.absences ?? []), newEntry],
        };
      }
      return s;
    });

    setSubjects(updatedSubjects);
  };

  const removeAbsence = async (entryId: string) => {
    const subjects = useEnvironmentStore.getState().subjects;
    if (!subjects) return;

    const updatedSubjects = subjects.map((s) => {
      if (s.id === subjectId) {
        return {
          ...s,
          absences: (s.absences ?? []).filter((entry) => entry.id !== entryId),
        };
      }
      return s;
    });

    setSubjects(updatedSubjects);
  };

  /** Devolve uma falta removida (o "Desfazer"). Lê o estado atual, não o da renderização. */
  const restoreAbsence = (entry: AbsenceEntry) => {
    const current = useEnvironmentStore.getState().subjects;
    if (!current) return;
    setSubjects(
      current.map((s) =>
        s.id === subjectId && !(s.absences ?? []).some((e) => e.id === entry.id)
          ? { ...s, absences: [...(s.absences ?? []), entry] }
          : s
      )
    );
  };

  const updateAbsence = async (entryId: string, count: number) => {
    const subjects = useEnvironmentStore.getState().subjects;
    if (!subjects) return;

    const updatedSubjects = subjects.map((s) => {
      if (s.id === subjectId) {
        return {
          ...s,
          absences: (s.absences ?? []).map((entry) =>
            entry.id === entryId ? { ...entry, count } : entry
          ),
        };
      }
      return s;
    });

    setSubjects(updatedSubjects);
  };

  const resetAbsences = async () => {
    if (!subjects) return;

    const updatedSubjects = subjects.map((s) => {
      if (s.id === subjectId) {
        return {
          ...s,
          absences: [],
        };
      }
      return s;
    });

    setSubjects(updatedSubjects);
  };

  return {
    absences,
    totalClasses,
    totalAbsences,
    manualAbsences,
    officialAbsences,
    hasMoodleAttendance,
    moodleAttendance: moodleAttendance ?? null,
    maxAbsences,
    remainingAbsences,
    addAbsence,
    removeAbsence,
    restoreAbsence,
    updateAbsence,
    resetAbsences,
  };
};

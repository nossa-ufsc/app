import { useMemo } from 'react';
import { useMoodleStore } from '@/features/moodle/hooks/use-moodle-store';
import { resolveGrades } from '../utils/resolve-grades';
import { useGradePlan } from './use-grade-plan-store';

/** Tudo de nota de uma matéria: o que veio do Moodle, o que a pessoa pôs e a junção. */
export const useSubjectGrades = (subjectId: string, overrides?: Record<string, number>) => {
  const isConnected = useMoodleStore((s) => s.isConnected);
  const courseLink = useMoodleStore((s) =>
    isConnected ? s.coursesBySubjectId[subjectId] : undefined
  );
  const stored = useMoodleStore((s) => s.gradesBySubjectId[subjectId]);
  // Avaliações de outro curso (o do semestre passado, antes do sync trazer o atual) não valem.
  const moodle =
    isConnected &&
    courseLink &&
    (stored?.courseId === undefined || stored.courseId === courseLink.courseId)
      ? stored
      : undefined;
  const { key, plan } = useGradePlan(subjectId);
  const resolved = useMemo(() => resolveGrades(moodle, plan, overrides), [moodle, plan, overrides]);
  return { key, plan, moodle, courseLink, isConnected, resolved };
};

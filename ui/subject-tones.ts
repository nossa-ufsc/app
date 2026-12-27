import { useMemo } from 'react';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { getActiveSubjects } from '@/utils/subjects';
import type { Subject } from '@/types';

/**
 * Tons por matéria na grade semanal. Cada cor identifica uma disciplina, por
 * isso a ordem é estável (ordem das matérias ativas) e os tons são claros o
 * bastante para o texto escuro por cima.
 */
const TONES = [
  { bg: '#DCE8F8', bgDark: '#1E3350', ink: '#0A4FA0', inkDark: '#9CC2F5' },
  { bg: '#DDF1EA', bgDark: '#173A30', ink: '#11694F', inkDark: '#8ED9BE' },
  { bg: '#F7EAD6', bgDark: '#3F2F17', ink: '#8A5A12', inkDark: '#F0C887' },
  { bg: '#EFE3F1', bgDark: '#352338', ink: '#6E3B78', inkDark: '#DDB2E5' },
  { bg: '#F8E1DF', bgDark: '#3E201E', ink: '#9A3A30', inkDark: '#F2B1A9' },
  { bg: '#E1EEF1', bgDark: '#183338', ink: '#1F6270', inkDark: '#9DD3DE' },
  { bg: '#ECEBD9', bgDark: '#33321B', ink: '#5F5A17', inkDark: '#D9D38E' },
] as const;

export type SubjectTone = { bg: string; ink: string };

/** `list` troca as matérias da pessoa por outras (dados de exemplo). */
export const useSubjectTones = (list?: Subject[]) => {
  const ownSubjects = useEnvironmentStore((state) => state.subjects);
  const subjects = list ?? ownSubjects;
  const { isDarkColorScheme } = useColorScheme();

  return useMemo(() => {
    const order = new Map(getActiveSubjects(subjects ?? []).map((s, idx) => [s.id, idx]));
    return (subjectId: string): SubjectTone => {
      const tone = TONES[(order.get(subjectId) ?? 0) % TONES.length];
      return isDarkColorScheme
        ? { bg: tone.bgDark, ink: tone.inkDark }
        : { bg: tone.bg, ink: tone.ink };
    };
  }, [subjects, isDarkColorScheme]);
};

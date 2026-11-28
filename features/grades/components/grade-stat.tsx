import { View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useBrand } from '@/theme/brand';
import { Stat } from '@/features/home/components/absence-stat';
import { PASSING_GRADE } from '@/features/moodle/utils/grade-simulator';
import { i18n } from '@/utils/i18n';
import type { ResolvedGrades } from '../types';
import { decimal, gradePosition, neededDecimal, noCapture } from '../utils/format';
import { outcomeOf, recoveryNeeded, roundUfsc } from '../utils/ufsc';

const RECOVERY_CLASS = 'text-yellow-600 dark:text-yellow-500';
const PASSED_CLASS = 'text-green-600 dark:text-green-500';

/** " · 6,0 no histórico" só quando o arredondamento muda o número. */
const historyHint = (value: number, compact: boolean) =>
  Math.abs(roundUfsc(value) - value) >= 0.05
    ? ` · ${compact ? decimal(roundUfsc(value)) : i18n.t('grades.caption.inHistory', { grade: decimal(roundUfsc(value)) })}`
    : '';

/** Maior nota que ainda dá pra fechar, tirando 10 em tudo que falta (pesos exatos). */
export const bestPossible = (resolved: ResolvedGrades) =>
  resolved.sim.earnedPoints +
  resolved.items.filter((i) => i.grade10 === null).reduce((acc, i) => acc + i.weightPct, 0) / 10;

/**
 * Legenda do box de nota. `compact`: o box de meia largura da tela da matéria, onde só
 * cabe uma linha curta (o detalhe fica na tela de notas).
 */
export const gradeCaption = (
  resolved: ResolvedGrades,
  { overAbsenceLimit = false, compact = false } = {}
) => {
  const t = i18n.t.bind(i18n);
  const { sim, isFinal, items, partialAverage } = resolved;
  const graded = items.filter((i) => i.grade10 !== null).length;
  if (resolved.mode === 'empty') {
    return {
      text:
        partialAverage !== null
          ? compact
            ? t('grades.caption.onlyMoodleAverage')
            : t('grades.caption.noMoodleItems')
          : t('grades.caption.nothingYet'),
    };
  }
  const closed = isFinal || (sim.remainingWeightPct === 0 && graded > 0);
  if (closed && partialAverage !== null) {
    const outcome = outcomeOf(partialAverage);
    // Acima do limite de faltas a nota não decide sozinha (e não tem recuperação).
    if (overAbsenceLimit)
      return outcome === 'passed'
        ? { text: t('grades.caption.gradeEnough') }
        : { text: t('grades.caption.belowAverage'), className: 'text-destructive' };
    if (outcome === 'passed')
      return {
        text: `${isFinal ? t('grades.caption.approved') : t('grades.caption.passes')}${historyHint(partialAverage, compact)}`,
        className: isFinal ? PASSED_CLASS : undefined,
      };
    if (outcome === 'recovery')
      return {
        text: compact
          ? t('grades.caption.goesToRecovery')
          : t('grades.caption.recoveryNeeds', {
              grade: neededDecimal(recoveryNeeded(partialAverage)),
            }),
        className: RECOVERY_CLASS,
      };
    return {
      text: isFinal
        ? t('grades.caption.failed')
        : compact
          ? t('grades.caption.fails')
          : t('grades.caption.failsNoRecovery'),
      className: 'text-destructive',
    };
  }
  if (sim.alreadyPassed) return { text: t('grades.caption.alreadyPassed') };
  if (sim.impossible) {
    const best = outcomeOf(bestPossible(resolved));
    if (best === 'recovery' && !overAbsenceLimit)
      return { text: t('grades.caption.onlyRecovery'), className: RECOVERY_CLASS };
    return { text: t('grades.caption.cantPass'), className: 'text-destructive' };
  }
  if (graded === 0) return { text: t('grades.caption.nothingYet') };
  if (sim.neededOnRemaining !== null)
    return {
      text: t('grades.caption.needsOnRest', { grade: neededDecimal(sim.neededOnRemaining) }),
    };
  return { text: t('grades.caption.gradedOf', { count: items.length, graded }) };
};

/**
 * A matéria como ficaria com as notas simuladas: as simuladas contam como lançadas.
 * null sem nada simulado.
 */
export const projectedGrades = (resolved: ResolvedGrades): ResolvedGrades | null => {
  const projection = resolved.projection;
  if (!projection) return null;
  return {
    ...resolved,
    items: resolved.items.map((item) =>
      item.grade10 === null && item.simulated10 !== null
        ? { ...item, grade10: item.simulated10 }
        : item
    ),
    sim: projection,
    partialAverage: projection.currentAverage,
    earnedPoints: projection.earnedPoints,
    isFinal: false,
    passed: null,
  };
};

export const GradeStat = ({
  resolved,
  overAbsenceLimit = false,
  chevron,
  label,
  compact = false,
}: {
  resolved: ResolvedGrades;
  overAbsenceLimit?: boolean;
  chevron?: boolean;
  label?: string;
  compact?: boolean;
}) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const value = resolved.partialAverage;
  const caption = gradeCaption(resolved, { overAbsenceLimit, compact });

  return (
    <View className="flex-1" {...noCapture}>
      <Stat
        label={label ?? (resolved.isFinal ? t('grades.finalGrade') : t('grades.partialAverage'))}
        figure={value !== null ? decimal(value) : '—'}
        chevron={chevron}
        meter={
          <View className="h-1 rounded-full bg-foreground/10">
            <View
              className="h-full rounded-full"
              style={{
                width: gradePosition(value ?? 0),
                backgroundColor: brand.fill,
              }}
            />
            <View
              className="absolute -top-1 h-3 w-0.5 rounded-full bg-foreground/50"
              style={{ left: gradePosition(PASSING_GRADE) }}
            />
          </View>
        }
        caption={caption.text}
        captionClassName={caption.className}
      />
    </View>
  );
};

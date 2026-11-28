import { View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Text } from '@/ui/text';
import { useBrand } from '@/theme/brand';
import { cn } from '@/utils/cn';
import { PASSING_GRADE } from '@/features/moodle/utils/grade-simulator';
import type { ResolvedGrades } from '../types';
import { gradeLabel, gradePosition } from '../utils/format';

const tabular = { fontVariant: ['tabular-nums' as const] };

/**
 * Uma régua de 0 a 10 com quanto cada avaliação já somou na nota final, na ordem da
 * lista, com o total em cima e o corte de 5,75 embaixo (a UFSC arredonda pra 6,0). Na
 * simulação, as notas de mentira aparecem mais claras depois das de verdade.
 */
export const GradeComposition = ({
  resolved,
  className,
}: {
  resolved: ResolvedGrades;
  className?: string;
}) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const real = resolved.items.filter((i) => (i.points ?? 0) > 0);
  const simulated = resolved.items.filter((i) => (i.simulatedPoints ?? 0) > 0);
  const shown = resolved.projectedPoints ?? resolved.earnedPoints;
  const isFinal = resolved.isFinal;
  const closed = isFinal || (resolved.projection ?? resolved.sim).remainingWeightPct === 0;
  const passing = shown !== null && shown >= PASSING_GRADE - 1e-9;

  return (
    <View
      className={cn('px-4 pt-3 pb-3', className)}
      accessible
      accessibilityLabel={
        shown !== null
          ? t(
              resolved.projectedPoints !== null
                ? 'grades.composition.a11ySimulated'
                : 'grades.composition.a11y',
              { points: gradeLabel(shown), cutoff: gradeLabel(PASSING_GRADE) }
            )
          : t('grades.composition.a11yCutoff', { cutoff: gradeLabel(PASSING_GRADE) })
      }>
      {shown !== null ? (
        <View className="mb-1 h-4">
          <View
            className="absolute w-16 items-center"
            // Centrado na ponta da barra, sem sair da régua nas pontas.
            style={{
              left: gradePosition(Math.min(9.5, Math.max(0.5, shown))),
              marginLeft: -32,
            }}>
            <Text
              className={cn(
                'text-[13px] leading-4 font-semibold',
                resolved.projectedPoints !== null
                  ? 'text-muted-foreground italic'
                  : isFinal && !passing
                    ? 'text-destructive'
                    : 'text-foreground'
              )}
              style={tabular}
              numberOfLines={1}>
              {gradeLabel(shown)}
            </Text>
          </View>
        </View>
      ) : null}
      <View className="h-6 justify-center">
        <View className="h-2.5 flex-row overflow-hidden rounded-full bg-foreground/10">
          {real.map((item, index) => (
            <View
              key={item.key}
              className={cn('h-full', index > 0 && 'ml-0.5')}
              style={{
                width: `${Math.min(100, (item.points ?? 0) * 10)}%`,
                backgroundColor: brand.fill,
                opacity: 1 - (index % 2) * 0.28,
              }}
            />
          ))}
          {simulated.map((item, index) => (
            <View
              key={`sim-${item.key}`}
              className={cn('h-full', (real.length > 0 || index > 0) && 'ml-0.5')}
              style={{
                width: `${Math.min(100, (item.simulatedPoints ?? 0) * 10)}%`,
                backgroundColor: brand.fill,
                opacity: 0.3,
              }}
            />
          ))}
        </View>
        <View
          className="absolute top-0 h-6 w-0.5 rounded-full bg-foreground/60"
          style={{ left: gradePosition(PASSING_GRADE) }}
        />
      </View>
      <View className="mt-1 h-4">
        {/* O número de cima é soma de pontos, não a média: diz isso quando ainda falta nota. */}
        {shown !== null && !closed ? (
          <Text className="absolute left-0 text-[12px] leading-4 text-muted-foreground">
            {resolved.projectedPoints !== null
              ? t('grades.composition.pointsSimulated')
              : t('grades.composition.pointsSecured')}
          </Text>
        ) : null}
        <Text
          className="absolute -ml-6 w-12 text-center text-[12px] leading-4 text-muted-foreground"
          style={[tabular, { left: gradePosition(PASSING_GRADE) }]}>
          {gradeLabel(PASSING_GRADE)}
        </Text>
      </View>
    </View>
  );
};

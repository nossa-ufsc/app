import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';

import { Text } from '@/ui/text';
import { ProgressIndicator } from '@/ui/progress-indicator';
import { useColorScheme } from '@/utils/use-color-scheme';
import { cn } from '@/utils/cn';
import { getAbsenceRisk } from '../hooks/use-subject-absence';

export const tabular = { fontVariant: ['tabular-nums' as const] };

export const riskText = {
  high: 'text-destructive',
  medium: 'text-yellow-600 dark:text-yellow-500',
  low: 'text-muted-foreground',
} as const;

export const riskFill = {
  high: 'bg-destructive',
  medium: 'bg-yellow-500',
  low: 'bg-primary',
} as const;

/** Um número grande com régua e legenda, como nos cards de resumo da matéria. */
export const Stat = ({
  label,
  figure,
  unit,
  meter,
  caption,
  captionClassName,
  chevron,
}: {
  label: string;
  figure: string;
  unit?: string;
  meter: React.ReactNode;
  caption: string;
  captionClassName?: string;
  /** Mostra que o bloco abre uma tela com o detalhe. */
  chevron?: boolean;
}) => {
  const { colors } = useColorScheme();
  return (
    <View className="flex-1 px-4 pt-3.5 pb-4">
      <View className="flex-row items-center justify-between">
        <Text className="text-[13px] text-muted-foreground">{label}</Text>
        {chevron ? <Ionicons name="chevron-forward" size={14} color={colors.grey} /> : null}
      </View>
      <Text className="mt-1 text-[30px] leading-9 font-medium" style={tabular}>
        {figure}
        {unit ? (
          <Text className="text-[17px] font-normal text-muted-foreground">{` ${unit}`}</Text>
        ) : null}
      </Text>
      <View className="mt-2.5">{meter}</View>
      <Text
        className={cn(
          'mt-2 text-[13px] leading-[18px]',
          captionClassName ?? 'text-muted-foreground'
        )}
        numberOfLines={1}>
        {caption}
      </Text>
    </View>
  );
};

export const AbsenceStat = ({
  total,
  max,
  remaining,
  chevron,
}: {
  total: number;
  max: number;
  remaining: number;
  chevron?: boolean;
}) => {
  const { t } = useTranslation();
  const risk = total > max ? 'high' : getAbsenceRisk(remaining, max);
  return (
    <Stat
      label={t('absences.title')}
      figure={String(total)}
      unit={t('absences.ofMax', { max })}
      chevron={chevron}
      meter={
        <ProgressIndicator
          value={Math.min(total, max)}
          max={max}
          className="h-1 bg-foreground/10"
          indicatorClassName={total === 0 ? 'bg-transparent' : riskFill[risk]}
        />
      }
      caption={
        total > max
          ? t('absences.overLimit', { count: total - max })
          : remaining === 0
            ? t('absences.atLimit')
            : t('absences.canMiss', { count: remaining })
      }
      captionClassName={riskText[risk]}
    />
  );
};

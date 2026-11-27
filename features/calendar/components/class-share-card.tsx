import { Pressable, Switch, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Text } from '@/ui/text';
import { useBrand } from '@/theme/brand';
import { useColorScheme } from '@/utils/use-color-scheme';
import {
  type ClassroomSummary,
  type Deadline,
} from '@/features/community/components/class-deadlines';

/**
 * O que o formulário da agenda faz com a turma ao salvar:
 * - `share`: publica a data na sala da matéria;
 * - `link`: a data veio da turma (ou bate com uma dela), então salvar confirma essa;
 * - `none`: fica só na agenda.
 */
export type ClassIntent =
  { kind: 'none' } | { kind: 'share' } | { kind: 'link'; deadline: Deadline; confirm: boolean };

const sameDay = (a: Date | string, b: Date | string) =>
  new Date(a).toDateString() === new Date(b).toDateString();

/** Data da turma no mesmo dia e do mesmo tipo: provavelmente é a mesma coisa. */
export const findClassMatch = (deadlines: Deadline[], date: Date, type: Deadline['type']) =>
  deadlines.find((d) => sameDay(d.date, date) && d.type === type);

/** Cartão no fim do formulário: compartilhar, ou confirmar a data que a turma já tem. */
export const ClassShareCard = ({
  classroom,
  intent,
  match,
  onChange,
}: {
  classroom: Pick<ClassroomSummary, 'classSize'>;
  intent: ClassIntent;
  /** Data da turma que parece ser a mesma que a pessoa está criando. */
  match: Deadline | undefined;
  onChange: (intent: ClassIntent) => void;
}) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  const otherCount = Math.max(0, classroom.classSize - 1);

  if (intent.kind === 'link') {
    const { deadline } = intent;
    return (
      <View className="mb-4 rounded-xl bg-card px-4 py-3">
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-1">
            <Text className="text-[17px]">{t('calendarItemSheet.class.linkedTitle')}</Text>
            <Text className="mt-0.5 text-[15px] text-muted-foreground" numberOfLines={1}>
              {`${deadline.title} · ${t('subjectActivities.confirmed', { count: deadline.confirmationsCount })}`}
            </Text>
          </View>
          <Pressable
            hitSlop={8}
            onPress={() => onChange({ kind: 'none' })}
            className="active:opacity-60">
            <Text className="text-[15px]" style={{ color: brand.ink }}>
              {t('calendarItemSheet.class.unlink')}
            </Text>
          </Pressable>
        </View>
        {deadline.confirmedByMe ? (
          <Text className="mt-3 border-t border-border pt-3 text-[15px] text-muted-foreground">
            {t('calendarItemSheet.class.alreadyConfirmed')}
          </Text>
        ) : (
          <View className="mt-3 flex-row items-center justify-between border-t border-border pt-3">
            <Text className="flex-1 text-[17px]">{t('calendarItemSheet.class.confirm')}</Text>
            <Switch
              value={intent.confirm}
              onValueChange={(confirm) => onChange({ ...intent, confirm })}
              trackColor={{ false: colors.grey2, true: colors.primary }}
            />
          </View>
        )}
      </View>
    );
  }

  return (
    <View className="mb-4">
      <View className="rounded-xl bg-card px-4 py-3">
        <View className="flex-row items-center justify-between gap-3">
          <Text className="flex-1 text-[17px]">{t('calendarItemSheet.class.share')}</Text>
          <Switch
            value={intent.kind === 'share'}
            onValueChange={(on) => onChange(on ? { kind: 'share' } : { kind: 'none' })}
            trackColor={{ false: colors.grey2, true: colors.primary }}
          />
        </View>
        {match ? (
          <View className="mt-3 flex-row items-center justify-between gap-3 border-t border-border pt-3">
            <Text className="flex-1 text-[15px] leading-5 text-muted-foreground">
              {t('calendarItemSheet.class.match', { title: match.title })}
            </Text>
            <Pressable
              hitSlop={8}
              onPress={() =>
                onChange({ kind: 'link', deadline: match, confirm: !match.confirmedByMe })
              }
              className="active:opacity-60">
              <Text className="text-[15px] font-medium" style={{ color: brand.ink }}>
                {t('calendarItemSheet.class.useMatch')}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
      <Text className="mt-2 px-4 text-[13px] leading-[18px] text-muted-foreground">
        {otherCount > 0
          ? t('calendarItemSheet.class.shareHint', { count: otherCount })
          : t('calendarItemSheet.class.shareHintAlone')}
      </Text>
    </View>
  );
};

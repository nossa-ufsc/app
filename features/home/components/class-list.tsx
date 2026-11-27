import { Fragment } from 'react';
import { Pressable, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Text } from '@/ui/text';
import { useSubjectTones } from '@/ui/subject-tones';
import { useBrand } from '@/theme/brand';
import { timeToMinutes } from '@/utils/time-mapping';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { cn } from '@/utils/cn';
import { getClassesForWeekDay } from '../hooks/use-schedule-store';
import { openSubject } from './home-ui';
import {
  formatClock,
  formatDuration,
  noOrphan,
  placeOf,
  tabular,
  useDayPlan,
  useNextDayLabel,
  type GroupedClassSlot,
} from '../hooks/use-home-today';

/**
 * As aulas do dia como lista de horário: hora à esquerda, nome e sala à
 * direita; o que já passou some, a aula atual/próxima fica em negrito. Depois
 * da última aula (ou num dia sem aula) mostra o próximo dia com aula.
 */
export const useClassList = (now: Date) => {
  const plan = useDayPlan(now);
  const subjects = useEnvironmentStore((s) => s.subjects);
  const dayLabel = useNextDayLabel();

  const showNext = !plan.featured && !!plan.nextDay;
  const classes = showNext
    ? getClassesForWeekDay(subjects, plan.nextDay!.date.getDay())
    : plan.classes;

  return {
    plan,
    showNext,
    classes,
    nextDayLabel: showNext ? dayLabel(plan.nextDay!) : null,
  };
};

/**
 * Cada linha: horário (início e fim) numa coluna fixa, um fio fino na cor da
 * matéria e o nome com sala e código. A aula em foco ganha uma linha em azul
 * quando ainda vai começar ("em 10 min"); entre aulas, um fio
 * azul marca o agora no ponto exato da lista.
 */
export const ClassList = ({ now }: { now: Date }) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const tones = useSubjectTones();
  const { plan, showNext, classes } = useClassList(now);

  // O marcador do agora entra antes da próxima aula quando não há aula em curso.
  const nowBefore =
    !showNext && plan.state === 'upcoming' && plan.featuredIndex > 0 ? plan.featured : null;

  const status = (slot: GroupedClassSlot) => {
    // Aula em curso não leva linha: o fim já está na coluna de horário e o destaque basta.
    if (showNext || slot !== plan.featured || plan.state === 'ongoing') return null;
    return t('homeHub.startsIn', { duration: formatDuration(plan.minutesUntil) });
  };

  return (
    <View className="gap-4">
      {classes.map((slot) => {
        const past = !showNext && timeToMinutes(slot.time.endTime) <= plan.nowMinutes;
        const focus = !showNext && slot === plan.featured;
        const tone = tones(slot.subject.id);
        const line = status(slot);
        return (
          <Fragment key={`${slot.subject.id}-${slot.time.startTime}`}>
            {slot === nowBefore ? (
              <View className="-my-1 flex-row items-center">
                <Text
                  className="w-14 text-[12px] font-medium"
                  style={[tabular, { color: brand.ink }]}>
                  {formatClock(plan.nowMinutes)}
                </Text>
                <View
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: brand.fill }}
                />
                <View className="h-px flex-1" style={{ backgroundColor: brand.fill }} />
              </View>
            ) : null}
            <Pressable
              onPress={() => openSubject(slot.subject.id)}
              className="flex-row active:opacity-60"
              style={{ opacity: past ? 0.4 : 1 }}>
              <View className="w-14">
                <Text
                  className={cn('text-[15px] leading-5', focus ? 'font-semibold' : 'font-medium')}
                  style={tabular}>
                  {slot.time.startTime}
                </Text>
                <Text className="text-[13px] leading-5 text-muted-foreground" style={tabular}>
                  {slot.time.endTime}
                </Text>
              </View>
              <View
                className="mr-3 rounded-full"
                style={{
                  // Fio cheio na aula em foco, fino nas outras: a cor da matéria sem lama.
                  width: 3,
                  transform: [{ scaleX: focus ? 1 : 0.5 }],
                  backgroundColor: past ? 'transparent' : tone.ink,
                }}
              />
              <View className="flex-1">
                {line ? (
                  <Text
                    className="mb-0.5 text-[13px] font-medium leading-4"
                    style={[tabular, { color: brand.ink }]}>
                    {line}
                  </Text>
                ) : null}
                <Text
                  className={cn(
                    'leading-[21px]',
                    focus ? 'text-[17px] font-semibold' : 'text-[16px] font-medium'
                  )}>
                  {noOrphan(slot.subject.name)}
                </Text>
                <Text
                  className="mt-0.5 text-[13px] leading-4 text-muted-foreground"
                  style={tabular}>
                  {[placeOf(slot), slot.subject.code].filter(Boolean).join(' · ')}
                </Text>
              </View>
            </Pressable>
          </Fragment>
        );
      })}
    </View>
  );
};

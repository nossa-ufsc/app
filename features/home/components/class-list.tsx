import { Fragment } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Text } from '@/ui/text';
import { useSubjectTones } from '@/ui/subject-tones';
import type { Subject } from '@/types';
import { useBrand } from '@/theme/brand';
import { timeToMinutes } from '@/utils/time-mapping';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { cn } from '@/utils/cn';
import { getClassesForWeekDay } from '../hooks/use-schedule-store';
import { openSubject } from './home-ui';
import { useLargeText } from './sections/use-large-text';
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

type DayPlan = ReturnType<typeof useDayPlan>;

/** O que as listas desenham; as prévias de Personalizar passam dados de exemplo. */
export type ClassListData = {
  plan: Pick<DayPlan, 'state' | 'featured' | 'featuredIndex' | 'minutesUntil' | 'nowMinutes'>;
  showNext: boolean;
  classes: GroupedClassSlot[];
};

type ClassListProps = {
  data: ClassListData;
  /** Matérias que definem a cor de cada fio; sem isso, as da pessoa. */
  subjects?: Subject[];
};

/** "Em 25 min" na aula em foco que ainda vai começar. */
const useClassStatus = ({ plan, showNext }: ClassListData) => {
  const { t } = useTranslation();
  return (slot: GroupedClassSlot) => {
    // Aula em curso não leva linha: o fim já está na coluna de horário e o destaque basta.
    if (showNext || slot !== plan.featured || plan.state === 'ongoing') return null;
    return t('homeHub.startsIn', { duration: formatDuration(plan.minutesUntil) });
  };
};

/** Coluna do horário: cresce com a letra do sistema para o "13:30" não quebrar no meio. */
const useTimeColumnWidth = () => {
  const { fontScale } = useWindowDimensions();
  return Math.max(56, Math.round(48 * fontScale));
};

const ClassRow = ({
  slot,
  past,
  focus,
  status,
  subjects,
}: {
  slot: GroupedClassSlot;
  past: boolean;
  focus: boolean;
  status: string | null;
  subjects?: Subject[];
}) => {
  const brand = useBrand();
  const tone = useSubjectTones(subjects)(slot.subject.id);
  const timeWidth = useTimeColumnWidth();
  return (
    <Pressable
      onPress={() => openSubject(slot.subject.id)}
      className="flex-row active:opacity-60"
      style={{ opacity: past ? 0.4 : 1 }}>
      <View style={{ width: timeWidth }}>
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
        {status ? (
          <Text
            className="mb-0.5 text-[13px] leading-4 font-medium"
            style={[tabular, { color: brand.ink }]}>
            {status}
          </Text>
        ) : null}
        <Text
          className={cn(
            'leading-[21px]',
            focus ? 'text-[17px] font-semibold' : 'text-[16px] font-medium'
          )}>
          {noOrphan(slot.subject.name)}
        </Text>
        <Text className="mt-0.5 text-[13px] leading-4 text-muted-foreground" style={tabular}>
          {[placeOf(slot), slot.subject.code].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </Pressable>
  );
};

/** Só a aula atual ou a próxima, e uma linha com a que vem depois dela. */
export const NextClass = ({ data, subjects }: ClassListProps) => {
  const { t } = useTranslation();
  const timeWidth = useTimeColumnWidth();
  const largeText = useLargeText();
  const { plan, showNext, classes } = data;
  const status = useClassStatus(data);
  // Aulas do dia encerradas e nenhuma nos próximos: sobra a última, já apagada.
  const over = !showNext && !plan.featured;
  const index = showNext ? 0 : over ? classes.length - 1 : plan.featuredIndex;
  const slot = classes[index];
  const next = classes[index + 1];
  if (!slot) return null;

  return (
    <View className="gap-3">
      <ClassRow slot={slot} past={over} focus={!over} status={status(slot)} subjects={subjects} />
      {next ? (
        <Pressable
          onPress={() => openSubject(next.subject.id)}
          hitSlop={8}
          // Alinhado ao nome da aula: coluna do horário + fio (3) + respiro (12).
          style={{ paddingLeft: timeWidth + 15 }}
          className="active:opacity-60">
          <Text
            className="text-[13px] leading-4 text-muted-foreground"
            style={tabular}
            numberOfLines={largeText ? 3 : 1}>
            {t('homeHub.thenClass', { time: next.time.startTime, name: next.subject.name })}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
};

/**
 * Cada linha: horário (início e fim) numa coluna fixa, um fio fino na cor da
 * matéria e o nome com sala e código. A aula em foco ganha uma linha em azul
 * quando ainda vai começar ("em 10 min"); entre aulas, um fio
 * azul marca o agora no ponto exato da lista.
 */
export const ClassList = ({ data, subjects }: ClassListProps) => {
  const brand = useBrand();
  const timeWidth = useTimeColumnWidth();
  const { plan, showNext, classes } = data;
  const status = useClassStatus(data);

  // O marcador do agora entra antes da próxima aula quando não há aula em curso.
  const nowBefore =
    !showNext && plan.state === 'upcoming' && plan.featuredIndex > 0 ? plan.featured : null;

  return (
    <View className="gap-4">
      {classes.map((slot) => {
        const past = !showNext && timeToMinutes(slot.time.endTime) <= plan.nowMinutes;
        const focus = !showNext && slot === plan.featured;
        return (
          <Fragment key={`${slot.subject.id}-${slot.time.startTime}`}>
            {slot === nowBefore ? (
              <View className="-my-1 flex-row items-center">
                <Text
                  className="text-[12px] font-medium"
                  style={[tabular, { color: brand.ink, width: timeWidth }]}>
                  {formatClock(plan.nowMinutes)}
                </Text>
                <View
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: brand.fill }}
                />
                <View className="h-px flex-1" style={{ backgroundColor: brand.fill }} />
              </View>
            ) : null}
            <ClassRow
              slot={slot}
              past={past}
              focus={focus}
              status={status(slot)}
              subjects={subjects}
            />
          </Fragment>
        );
      })}
    </View>
  );
};

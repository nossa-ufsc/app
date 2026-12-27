import { View } from 'react-native';
import { useTranslation } from 'react-i18next';

import type { HomeLayouts } from '@/types';
import { SectionHeader } from '@/ui/section-header';
import { Text } from '@/ui/text';
import { useClassWeek } from '../../hooks/use-home-today';
import { ClassList, NextClass, useClassList } from '../class-list';
import { ClassWeek } from '../class-week';
import { useLargeText } from './use-large-text';

export const ClassesSection = ({ now, layout }: { now: Date; layout: HomeLayouts['classes'] }) => {
  // Com letra grande o código da matéria não cabe na coluna do dia: a semana volta a ser lista.
  const largeText = useLargeText();
  if (layout === 'week' && !largeText) return <WeekClasses now={now} />;
  return <DayClasses now={now} onlyNext={layout === 'next'} />;
};

const DayClasses = ({ now, onlyNext }: { now: Date; onlyNext: boolean }) => {
  const { t } = useTranslation();
  const data = useClassList(now);
  const { classes, nextDayLabel } = data;
  const range =
    classes.length > 0
      ? `${classes[0].time.startTime}–${classes[classes.length - 1].time.endTime}`
      : null;

  return (
    <View className="mb-10 px-5">
      <SectionHeader title={nextDayLabel ?? t('homeHub.classes')} detail={range} />
      {classes.length === 0 ? (
        <Text className="text-[15px] text-muted-foreground">{t('homeHub.noClassesToday')}</Text>
      ) : onlyNext ? (
        <NextClass data={data} />
      ) : (
        <ClassList data={data} />
      )}
    </View>
  );
};

const WeekClasses = ({ now }: { now: Date }) => {
  const { t } = useTranslation();
  const { days, isNextWeek, isEmpty } = useClassWeek(now);
  return (
    <View className="mb-10 px-5">
      <SectionHeader
        title={t('homeHub.classes')}
        detail={t(isNextWeek ? 'homeHub.nextWeek' : 'homeHub.thisWeek')}
      />
      {isEmpty ? (
        <Text className="text-[15px] text-muted-foreground">
          {t(isNextWeek ? 'homeHub.noClassesNextWeek' : 'homeHub.noClassesThisWeek')}
        </Text>
      ) : (
        <ClassWeek days={days} />
      )}
    </View>
  );
};

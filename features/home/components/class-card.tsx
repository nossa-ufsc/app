import { Subject } from '@/types';
import { Text } from '@/ui/text';
import { Pressable, TouchableOpacity, View } from 'react-native';
import { ProgressIndicator } from '@/ui/progress-indicator';
import { cn } from '@/utils/cn';
import { getAbsenceRisk, useSubjectAbsence } from '../hooks/use-subject-absence';
import { formatClassPlace } from '../hooks/use-schedule-store';
import { useCalendar } from '@/features/calendar/hooks/use-calendar';
import { useCalendarColors } from '@/features/calendar/hooks/use-calendar-colors';
import * as DropdownMenu from 'zeego/dropdown-menu';
import { Ionicons } from '@expo/vector-icons';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useActionSheet } from '@/ui/action-sheet';
import { useToast } from '@/ui/toast';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { getDateLocale } from '@/utils/i18n/get-date-locale';

const tabular = { fontVariant: ['tabular-nums'] as const };

interface ClassCardProps {
  subject: Subject;
  time: {
    startTime: string;
    endTime: string;
    room: string;
    center: string;
  };
  onPress: () => void;
  consecutiveClasses: number;
  currentDate: Date;
}

export const ClassCard = ({
  subject,
  time,
  onPress,
  consecutiveClasses,
  currentDate,
}: ClassCardProps) => {
  const {
    absences,
    totalAbsences,
    maxAbsences,
    remainingAbsences,
    addAbsence,
    removeAbsence,
    restoreAbsence,
  } = useSubjectAbsence(subject.id);
  const absenceRisk = getAbsenceRisk(remainingAbsences, maxAbsences);
  const isHighAbsence = absenceRisk === 'high';
  const isMediumAbsence = absenceRisk === 'medium';
  const { getItemsByDateAndSubject } = useCalendar();
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const palette = useCalendarColors();
  const { show: showActionSheet } = useActionSheet();
  const toast = useToast();

  const handleAddAbsence = () => {
    if (consecutiveClasses > 0) {
      showActionSheet({
        title: t('classCard.addAbsenceTitle'),
        message: t('classCard.howManyClasses'),
        actions: Array.from({ length: consecutiveClasses + 1 }, (_, i) => ({
          label: t('common.classCount', { count: i + 1 }),
          onPress: () => addAbsence(currentDate, i + 1, false),
        })),
      });
    } else {
      addAbsence(currentDate, 1, false);
    }
  };

  const classAbsences = absences.filter((entry) => entry.date === currentDate.toDateString());

  const hasAbsenceForClass = classAbsences.length > 0;

  const todayItems = getItemsByDateAndSubject(currentDate, subject);

  const handleRemoveAbsence = () => {
    const entry = classAbsences[0];
    removeAbsence(entry.id);
    toast.undoable({
      message: t('classCard.absenceRemoved'),
      icon: 'remove-circle-outline',
      undo: () => restoreAbsence(entry),
    });
  };

  const room = formatClassPlace(time.center, time.room);
  const absenceTone = isHighAbsence
    ? 'text-destructive'
    : isMediumAbsence
      ? 'text-yellow-600 dark:text-yellow-500'
      : 'text-muted-foreground';

  return (
    <TouchableOpacity
      activeOpacity={0.7}
      className="mb-3 rounded-2xl bg-card px-4 py-3.5"
      style={{ borderCurve: 'continuous' }}
      onPress={onPress}>
      <View className="flex-row items-start gap-3">
        <View className="flex-1">
          <Text className="text-[15px] font-medium text-muted-foreground" style={tabular}>
            {time.startTime}–{time.endTime}
          </Text>
          <Text className="mt-0.5 text-[17px] font-semibold leading-[22px]" numberOfLines={2}>
            {subject.name}
          </Text>
          <Text className="mt-0.5 text-[13px] text-muted-foreground" numberOfLines={1}>
            {[room, subject.code].filter(Boolean).join(' · ')}
          </Text>
        </View>

        <DropdownMenu.Root>
          <DropdownMenu.Trigger>
            <Pressable
              onPressIn={() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)}
              hitSlop={16}
              className="-mr-1 h-7 w-7 items-center justify-center active:opacity-50">
              <Ionicons name="ellipsis-horizontal" size={18} color={colors.grey} />
            </Pressable>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content>
            <DropdownMenu.Item
              key="absence"
              onSelect={hasAbsenceForClass ? handleRemoveAbsence : handleAddAbsence}>
              <DropdownMenu.ItemTitle>
                {hasAbsenceForClass ? t('classCard.removeAbsence') : t('classCard.addAbsence')}
              </DropdownMenu.ItemTitle>
            </DropdownMenu.Item>
            <DropdownMenu.Item key="details" onSelect={onPress}>
              <DropdownMenu.ItemTitle>{t('classCard.viewDetails')}</DropdownMenu.ItemTitle>
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Root>
      </View>

      <View className="mt-3 flex-row items-center gap-3">
        <View className="flex-1">
          <ProgressIndicator
            value={totalAbsences}
            max={maxAbsences}
            className="bg-foreground/10 h-1"
            indicatorClassName={cn(
              totalAbsences === 0
                ? 'bg-transparent'
                : isHighAbsence
                  ? 'bg-destructive'
                  : isMediumAbsence
                    ? 'bg-yellow-500'
                    : 'bg-primary'
            )}
          />
        </View>
        <Text className={cn('text-[13px]', absenceTone)} style={tabular}>
          {t('classCard.absencesOf', { count: totalAbsences, max: maxAbsences })}
        </Text>
      </View>

      {hasAbsenceForClass && (
        <Text className="mt-2 text-[13px] text-destructive">
          {t('classCard.absenceRegistered', { count: classAbsences[0].count })}
        </Text>
      )}

      {!!todayItems?.length && (
        <View className="mt-3 gap-1.5 border-t border-border pt-3">
          {todayItems.map((item) => (
            <View key={item.id} className="flex-row items-center gap-2.5">
              <View
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: palette.item(item).accent }}
              />
              <Text className="flex-1 text-[15px]" numberOfLines={1}>
                {item.title}
              </Text>
              <Text className="text-[13px] text-muted-foreground" style={tabular}>
                {new Date(item.date).toLocaleTimeString(getDateLocale(), {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </Text>
            </View>
          ))}
        </View>
      )}
    </TouchableOpacity>
  );
};

import { useEffect, useRef } from 'react';
import { ScrollView, View } from 'react-native';
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { BottomSheetModal } from '@gorhom/bottom-sheet';
import { useTranslation } from 'react-i18next';

import type { AbsenceEntry } from '@/types';
import { Sheet } from '@/ui/bottom-sheet';
import { Group, Row } from '@/ui/grouped-list';
import { SectionHeader } from '@/ui/section-header';
import { SwipeableRow } from '@/ui/swipeable-row';
import { useActionSheet } from '@/ui/action-sheet';
import { useToast } from '@/ui/toast';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { useColorScheme } from '@/utils/use-color-scheme';
import { timeAgo } from '@/features/community/utils/community';
import { useMoodleStore } from '@/features/moodle/hooks/use-moodle-store';
import { syncMoodleSubjectDetails } from '@/features/moodle/hooks/use-moodle-sync';
import { AbsenceSheet } from '../components/absence-sheet';
import { AbsenceStat } from '../components/absence-stat';
import { useSubjectAbsence } from '../hooks/use-subject-absence';

const COUNT_OPTIONS = [1, 2, 3, 4];

const percent = (value: number) =>
  value.toLocaleString(getDateLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const entryDate = (entry: AbsenceEntry) =>
  new Date(entry.date).toLocaleDateString(getDateLocale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

/**
 * Tudo sobre as faltas de uma matéria: o total contra o limite, de onde vem cada
 * número (chamada do Moodle e o que a pessoa marcou no app) e a lista editável
 * das faltas marcadas.
 */
export const SubjectAbsences = () => {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const isFocused = useIsFocused();
  const toast = useToast();
  const { colors } = useColorScheme();
  const { show: showActionSheet } = useActionSheet();
  const sheetRef = useRef<BottomSheetModal>(null);

  const subjects = useEnvironmentStore((s) => s.subjects);
  const subject = subjects?.find((s) => s.id === id);
  const moodleConnected = useMoodleStore((s) => s.isConnected);
  const courseLink = useMoodleStore((s) => (id ? s.coursesBySubjectId[id] : undefined));
  const tokenExpired = useMoodleStore((s) => s.tokenExpired);
  const {
    absences,
    totalClasses,
    totalAbsences,
    manualAbsences,
    officialAbsences,
    maxAbsences,
    remainingAbsences,
    hasMoodleAttendance,
    moodleAttendance,
    addAbsence,
    removeAbsence,
    restoreAbsence,
    updateAbsence,
  } = useSubjectAbsence(id);

  useEffect(() => {
    if (isFocused && subjects && !subject && router.canGoBack()) router.back();
  }, [isFocused, subjects, subject, router]);

  useEffect(() => {
    if (isFocused && subject?.id && moodleConnected) syncMoodleSubjectDetails(subject.id);
    // Pelo id: editar uma falta troca o objeto da matéria e não deve puxar o Moodle de novo.
  }, [isFocused, subject?.id, moodleConnected]);

  if (!subject) return null;

  const attendance = hasMoodleAttendance ? moodleAttendance : null;
  const sorted = [...absences].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  const remove = (entry: AbsenceEntry) => {
    removeAbsence(entry.id);
    toast.undoable({
      message: t('classCard.absenceRemoved'),
      icon: 'remove-circle-outline',
      undo: () => restoreAbsence(entry),
    });
  };

  const openEntry = (entry: AbsenceEntry) => {
    Haptics.selectionAsync();
    showActionSheet({
      title: entryDate(entry),
      message: t('classCard.howManyClasses'),
      actions: [
        // Blocos longos (laboratório, estágio) podem ter mais de 4 aulas no dia.
        ...[...new Set([...COUNT_OPTIONS, entry.count])]
          .sort((a, b) => a - b)
          .map((count) => ({
            label: t('common.classCount', { count }),
            selected: entry.count === count,
            onPress: () => updateAbsence(entry.id, count),
          })),
        {
          label: t('classCard.removeAbsence'),
          icon: 'trash-outline' as const,
          destructive: true,
          onPress: () => remove(entry),
        },
      ],
    });
  };

  const openAdd = () => {
    Haptics.selectionAsync();
    sheetRef.current?.present();
  };

  const faltas = (count: number) => t('absences.count', { count });
  // "Chamada atualizada há 2 h." / "… 3 de dez." (a data já termina em ponto).
  const updated = attendance
    ? t('absences.updated', { when: timeAgo(t, attendance.updatedAt) }).replace(/\.?$/, '.')
    : null;
  const moodleFooter = [
    !moodleConnected
      ? t('absences.connectMoodle')
      : tokenExpired
        ? t('absences.tokenExpired')
        : attendance
          ? attendance.percentageCompleted !== null
            ? t('absences.presence', { percent: percent(attendance.percentageCompleted) })
            : null
          : courseLink
            ? t('absences.noAttendance')
            : t('absences.notInMoodle'),
    moodleConnected ? updated : null,
    totalClasses > 0 ? null : t('absences.noSchedule'),
  ]
    .filter(Boolean)
    .join(' ');

  const listFooter = attendance ? t('absences.listFooterMoodle') : undefined;

  return (
    <>
      <Stack.Screen
        options={{
          title: subject.code
            ? t('absences.titleWithCode', { code: subject.code })
            : t('absences.title'),
        }}
      />
      <ScrollView
        className="flex-1 bg-background"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="px-4 pt-3 pb-32">
        <View className="gap-8">
          {totalClasses > 0 ? (
            <View>
              <View
                className="flex-row overflow-hidden rounded-xl bg-card"
                style={{ borderCurve: 'continuous' }}>
                <AbsenceStat
                  total={totalAbsences}
                  max={maxAbsences}
                  remaining={remainingAbsences}
                />
              </View>
            </View>
          ) : null}

          <View>
            <SectionHeader className="px-1" title={t('absences.details')} />
            <Group footer={moodleFooter}>
              {attendance ? (
                <Row
                  title={t('absences.moodleAttendance')}
                  subtitle={t('absences.sessionsDone', {
                    done: attendance.sessionsCompleted,
                    total: attendance.sessionsTotal,
                  })}
                  value={faltas(officialAbsences)}
                />
              ) : null}
              <Row
                title={attendance ? t('absences.markedInApp') : t('absences.markedByYou')}
                value={faltas(manualAbsences)}
              />
              {totalClasses > 0 ? (
                <Row
                  title={t('absences.limit')}
                  subtitle={t(attendance ? 'absences.limitDetailMoodle' : 'absences.limitDetail', {
                    total: totalClasses,
                  })}
                  value={faltas(maxAbsences)}
                />
              ) : null}
            </Group>
          </View>

          <View>
            <SectionHeader
              className="px-1"
              title={attendance ? t('absences.markedInApp') : t('absences.yourAbsences')}
              action={t('subjectDetails.addAbsence')}
              onAction={openAdd}
            />
            <Group footer={sorted.length > 0 ? listFooter : undefined}>
              {sorted.length === 0 ? (
                <Row title={t('classCard.addAbsence')} tint onPress={openAdd} />
              ) : null}
              {sorted.map((entry) => (
                <SwipeableRow
                  key={entry.id}
                  trailing={[
                    {
                      label: t('absences.delete'),
                      icon: 'trash-outline',
                      color: colors.destructive,
                      onPress: () => remove(entry),
                    },
                  ]}>
                  <Row
                    title={entryDate(entry)}
                    value={t('common.classCount', { count: entry.count })}
                    chevron
                    onPress={() => openEntry(entry)}
                  />
                </SwipeableRow>
              ))}
            </Group>
          </View>
        </View>
      </ScrollView>

      <Sheet
        onAnimate={() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)}
        ref={sheetRef}
        enableDynamicSizing>
        <AbsenceSheet
          onSubmit={(date, count) => addAbsence(date, count, true)}
          onClose={() => sheetRef.current?.dismiss()}
        />
      </Sheet>
    </>
  );
};

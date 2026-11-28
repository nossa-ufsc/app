import { memo, useCallback, useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useMutation } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { useTranslation } from 'react-i18next';
import { usePostHog } from 'posthog-react-native';

import { api } from '@/convex/_generated/api';
import { SectionHeader } from '@/ui/section-header';
import { Group, Row } from '@/ui/grouped-list';
import { useActionSheet, type SheetAction } from '@/ui/action-sheet';
import { usePendingRemovals, useToast } from '@/ui/toast';
import { SwipeableRow, type SwipeAction } from '@/ui/swipeable-row';
import { useBrand } from '@/theme/brand';
import { useColorScheme } from '@/utils/use-color-scheme';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { useCalendar } from '@/features/calendar/hooks/use-calendar';
import { MoodleBadge } from '@/features/moodle/components/moodle-badge';
import type { Subject } from '@/types';
import { useCachedQuery } from '@/utils/use-cached-query';
import { communityErrorMessage } from '../utils/community';

const REPORT_REASONS = ['harassment', 'sexual', 'political', 'spam', 'other'] as const;

export type ClassroomSummary = NonNullable<
  FunctionReturnType<typeof api.classrooms.getClassroomSummary>
>;
export type Deadline = FunctionReturnType<
  typeof api.classrooms.listUpcomingDeadlines
>['items'][number];

/** Quantas datas a prévia mostra (as mais próximas, de hoje em diante). */
const PREVIEW_COUNT = 3;

export const startOfToday = () => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
};

export const shortDate = (date: Date | string | number) =>
  new Date(date)
    .toLocaleDateString(getDateLocale(), { day: 'numeric', month: 'short' })
    .replace('.', '');

const longDate = (date: string) =>
  new Date(date).toLocaleDateString(getDateLocale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

/**
 * Ações de uma data da turma, usadas na prévia e na lista completa:
 * - tocar abre o sheet com contexto (autor, confirmações) e "Confirmar" em destaque;
 * - arrastar é atalho: direita confirma, esquerda salva na agenda e apaga/denuncia;
 * - confirmar usa atualização otimista (0 ms) com reversão automática em erro;
 * - apagar a própria data tem "Desfazer" (só apaga no servidor depois do prazo).
 */
export const useDeadlineActions = (subject: Subject) => {
  const { t } = useTranslation();
  const { show: showActionSheet } = useActionSheet();
  const toast = useToast();
  const isPendingRemoval = usePendingRemovals();
  const brand = useBrand();
  const { colors } = useColorScheme();
  const { getItemsBySubject, addItem } = useCalendar();
  const posthog = usePostHog();
  const toggleConfirmation = useMutation(api.classrooms.toggleDeadlineConfirmation);
  const removeDeadline = useMutation(api.classrooms.removeDeadline);
  const report = useMutation(api.reports.reportContent);
  const items = getItemsBySubject(subject);
  const [optimisticConfirms, setOptimisticConfirms] = useState<
    Record<string, { confirmed: boolean; count: number }>
  >({});

  const resolveDeadline = useCallback(
    (deadline: Deadline): Deadline => {
      const override = optimisticConfirms[deadline._id];
      if (!override) return deadline;
      // Servidor alcançou o estado otimista: pode exibir direto.
      if (override.confirmed === deadline.confirmedByMe) return deadline;
      return {
        ...deadline,
        confirmedByMe: override.confirmed,
        confirmationsCount: override.count,
      };
    },
    [optimisticConfirms]
  );

  // Limpa overrides quando o objeto muda no servidor (mantém o mapa pequeno).
  useEffect(() => {
    if (Object.keys(optimisticConfirms).length === 0) return;
    const timer = setTimeout(() => setOptimisticConfirms({}), 4000);
    return () => clearTimeout(timer);
  }, [optimisticConfirms]);

  const isSaved = useCallback(
    (deadline: Deadline) =>
      items.some(
        (item) =>
          (deadline.externalId && item.externalId === deadline.externalId) ||
          (item.title.trim().toLowerCase() === deadline.title.trim().toLowerCase() &&
            new Date(item.date).toDateString() === new Date(deadline.date).toDateString())
      ),
    [items]
  );

  /** Some da lista na hora em que é apagada (o servidor só recebe depois do "Desfazer"). */
  const isVisible = useCallback(
    (deadline: Deadline) => !isPendingRemoval(deadline._id),
    [isPendingRemoval]
  );

  const runSafely = useCallback(
    async (task: () => Promise<unknown>) => {
      try {
        await task();
      } catch (error) {
        Alert.alert(t('common.error'), communityErrorMessage(t, error));
      }
    },
    [t]
  );

  const toggle = useCallback(
    (rawDeadline: Deadline) => {
      const deadline = resolveDeadline(rawDeadline);
      const nextConfirmed = !deadline.confirmedByMe;
      const nextCount = Math.max(0, deadline.confirmationsCount + (nextConfirmed ? 1 : -1));
      Haptics.selectionAsync();
      setOptimisticConfirms((prev) => ({
        ...prev,
        [deadline._id]: { confirmed: nextConfirmed, count: nextCount },
      }));
      toggleConfirmation({ deadlineId: deadline._id }).catch((error) => {
        setOptimisticConfirms((prev) => {
          const { [deadline._id]: _, ...rest } = prev;
          return rest;
        });
        Alert.alert(t('common.error'), communityErrorMessage(t, error));
      });
    },
    [resolveDeadline, toggleConfirmation, t]
  );

  const save = useCallback(
    async (deadline: Deadline) => {
      await addItem({
        title: deadline.title,
        description: deadline.description ?? undefined,
        date: new Date(deadline.date),
        subject,
        type: deadline.type,
        notificationEnabled: false,
      });
      posthog.capture('calendar_item_added', { type: deadline.type, source: 'deadline' });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ message: t('subjectActivities.savedToast'), icon: 'calendar-outline' });
    },
    [addItem, posthog, subject, toast, t]
  );

  const remove = useCallback(
    (deadline: Deadline) =>
      toast.undoable({
        message: t('subjectActivities.removed'),
        hideId: deadline._id,
        undo: () => {},
        commit: () => removeDeadline({ deadlineId: deadline._id }),
        onCommitError: (error) => Alert.alert(t('common.error'), communityErrorMessage(t, error)),
      }),
    [toast, t, removeDeadline]
  );

  /** Data falsa ou ofensiva: denúncia, como nos posts (várias denúncias tiram do ar). */
  const reportDeadline = useCallback(
    (deadline: Deadline) =>
      showActionSheet({
        title: t('community.report.action'),
        message: deadline.title,
        actions: REPORT_REASONS.map((reason) => ({
          label: t(`community.report.reasons.${reason}`),
          onPress: () =>
            runSafely(async () => {
              const res = await report({ targetType: 'deadline', targetId: deadline._id, reason });
              toast.show({
                message: res.alreadyReported
                  ? t('community.report.already')
                  : t('community.report.thanksTitle'),
                icon: 'flag-outline',
              });
            }),
        })),
      }),
    [showActionSheet, t, runSafely, report, toast]
  );

  const openDeadline = useCallback(
    (rawDeadline: Deadline) => {
      const deadline = resolveDeadline(rawDeadline);
      const saved = isSaved(deadline);
      const author = deadline.createdBy?.displayName;
      const actions: (SheetAction | null)[] = [
        deadline.confirmedByMe
          ? {
              label: t('subjectActivities.unconfirm'),
              icon: 'close-circle-outline',
              onPress: () => toggle(deadline),
            }
          : null,
        saved
          ? null
          : {
              label: t('subjectActivities.save'),
              icon: 'calendar-outline',
              onPress: () => save(deadline),
            },
        deadline.isMine
          ? {
              label: t('subjectActivities.remove'),
              icon: 'trash-outline',
              destructive: true,
              onPress: () => remove(deadline),
            }
          : {
              label: t('community.report.action'),
              icon: 'flag-outline',
              destructive: true,
              onPress: () => reportDeadline(deadline),
            },
      ];
      showActionSheet({
        title: deadline.title,
        message: [
          [
            t(`calendarItemSheet.types.${deadline.type}`),
            longDate(deadline.date),
            author && !deadline.isMine ? t('subjectActivities.byAuthor', { name: author }) : null,
          ]
            .filter(Boolean)
            .join(' · '),
          deadline.description,
        ]
          .filter(Boolean)
          .join('\n\n'),
        badge:
          deadline.confirmationsCount > 0
            ? {
                label: t('subjectActivities.confirmed', { count: deadline.confirmationsCount }),
                icon: 'checkmark',
              }
            : undefined,
        primary: deadline.confirmedByMe
          ? undefined
          : {
              label: t('subjectActivities.confirm'),
              icon: 'checkmark-circle',
              onPress: () => toggle(deadline),
            },
        actions: actions.filter((action): action is SheetAction => action !== null),
      });
    },
    [resolveDeadline, isSaved, t, toggle, save, remove, reportDeadline, showActionSheet]
  );

  /** Atalhos por swipe; a borda de cada lado é a do swipe completo. */
  const swipeActions = useCallback(
    (rawDeadline: Deadline) => {
      const deadline = resolveDeadline(rawDeadline);
      return {
        leading: [
          deadline.confirmedByMe
            ? {
                label: t('subjectActivities.unconfirmShort'),
                icon: 'close' as const,
                color: colors.grey,
                onPress: () => toggle(deadline),
              }
            : {
                label: t('subjectActivities.confirmShort'),
                icon: 'checkmark' as const,
                color: brand.fill,
                onPress: () => toggle(deadline),
              },
        ],
        trailing: [
          deadline.isMine
            ? {
                label: t('subjectActivities.removeShort'),
                icon: 'trash-outline' as const,
                color: colors.destructive,
                onPress: () => remove(deadline),
              }
            : {
                label: t('community.report.action'),
                icon: 'flag-outline' as const,
                color: colors.destructive,
                onPress: () => reportDeadline(deadline),
              },
          ...(isSaved(deadline)
            ? []
            : [
                {
                  label: t('subjectActivities.saveShort'),
                  icon: 'calendar-outline' as const,
                  color: colors.grey,
                  onPress: () => save(deadline),
                },
              ]),
        ],
      };
    },
    [
      resolveDeadline,
      t,
      colors.grey,
      colors.destructive,
      brand.fill,
      toggle,
      remove,
      reportDeadline,
      isSaved,
      save,
    ]
  );

  return { isSaved, isVisible, resolveDeadline, openDeadline, swipeActions };
};

export const DeadlineRow = memo(function DeadlineRow({
  deadline,
  saved,
  onPress,
  swipe,
  hint,
}: {
  deadline: Deadline;
  saved: boolean;
  onPress: () => void;
  swipe: { leading: SwipeAction[]; trailing: SwipeAction[] };
  /** Mostra a dica de swipe nesta linha (uma vez na vida). */
  hint?: boolean;
}) {
  const { t } = useTranslation();
  const isMoodle = deadline.source === 'moodle';
  return (
    <SwipeableRow
      leading={swipe.leading}
      trailing={swipe.trailing}
      hintKey={hint ? 'deadline-row-swipe' : undefined}>
      <Row
        title={deadline.title}
        subtitle={[
          t(`calendarItemSheet.types.${deadline.type}`),
          !isMoodle
            ? t('subjectActivities.confirmed', { count: deadline.confirmationsCount })
            : null,
          !isMoodle && deadline.confirmedByMe ? t('subjectActivities.confirmedByMe') : null,
          saved ? t('subjectActivities.saved') : null,
        ]
          .filter(Boolean)
          .join(' · ')}
        value={shortDate(deadline.date)}
        onPress={onPress}>
        {isMoodle ? (
          <View className="mt-1.5 flex-row items-center">
            <MoodleBadge />
          </View>
        ) : null}
      </Row>
    </SwipeableRow>
  );
});

/**
 * As próximas datas da turma (a prévia). Exportado para a tela da matéria pedir
 * junto com a sala, em vez de só depois dela: com os mesmos argumentos, a Convex
 * reaproveita a mesma assinatura e o `ClassDeadlines` já monta com os dados.
 */
export const useUpcomingDeadlines = (subjectCode: string | undefined) =>
  useCachedQuery(
    api.classrooms.listUpcomingDeadlines,
    subjectCode ? { subjectCode, from: startOfToday().toISOString(), limit: PREVIEW_COUNT } : 'skip'
  );

/**
 * Prévia das datas compartilhadas pela turma: busca só as 3 mais próximas via query
 * dedicada (`listUpcomingDeadlines`), totalmente independente da lista de colegas.
 */
export const ClassDeadlines = ({ subject }: { subject: Subject }) => {
  const { t } = useTranslation();
  const upcoming = useUpcomingDeadlines(subject.code);
  const { isSaved, isVisible, resolveDeadline, openDeadline, swipeActions } =
    useDeadlineActions(subject);

  if (upcoming === undefined) return null;

  const preview = upcoming.items.filter(isVisible).map(resolveDeadline);

  return (
    <View>
      <SectionHeader
        className="px-1"
        title={t('subjectActivities.fromClass')}
        action={t('subjectActivities.share')}
        onAction={() =>
          router.push({ pathname: '/share-deadline', params: { subjectCode: subject.code } })
        }
      />
      <Group footer={t('subjectActivities.sharedHint')}>
        {preview.length === 0 ? <Row subtitle={t('subjectActivities.noUpcoming')} /> : null}
        {preview.map((deadline, index) => (
          <DeadlineRow
            key={deadline._id}
            deadline={deadline}
            saved={isSaved(deadline)}
            onPress={() => openDeadline(deadline)}
            swipe={swipeActions(deadline)}
            hint={index === 0}
          />
        ))}
        {preview.length > 0 || upcoming.hasMore || upcoming.hasPast ? (
          <Row
            title={t('subjectActivities.seeAll')}
            tint
            chevron
            onPress={() => router.push({ pathname: '/deadlines/[id]', params: { id: subject.id } })}
          />
        ) : null}
      </Group>
    </View>
  );
};

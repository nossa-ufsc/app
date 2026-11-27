import { memo, useCallback, useMemo } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { usePaginatedQuery } from 'convex/react';
import { useTranslation } from 'react-i18next';

import { api } from '@/convex/_generated/api';
import { Text } from '@/ui/text';
import { EmptyState } from '@/ui/empty-state';
import { groupedEdgeClass } from '@/ui/grouped-list';
import { SectionHeader } from '@/ui/section-header';
import { useColorScheme } from '@/utils/use-color-scheme';
import { LIST_PERF_PROPS, useAutoFillPagination } from '@/utils/pagination';
import { ClassmateRow } from '@/features/community/components/classmate-row';
import { useEventAttendance, type Attendee } from '../hooks/use-event-attendance';

const PAGE_SIZE = 25;

type Item =
  | { kind: 'header'; key: string; title: string; detail: string | null; first: boolean }
  | { kind: 'person'; key: string; person: Attendee; isFirst: boolean; isLast: boolean };

const PersonRow = memo(function PersonRow({
  person,
  isFirst,
  isLast,
}: {
  person: Attendee;
  isFirst: boolean;
  isLast: boolean;
}) {
  return (
    <View className={groupedEdgeClass(isFirst, isLast)}>
      {!isFirst ? <View className="ml-[60px] h-px bg-border" /> : null}
      <ClassmateRow mate={person} />
    </View>
  );
});

const toPeople = (section: string, people: Attendee[]): Item[] =>
  people.map((person, index) => ({
    kind: 'person',
    key: `${section}-${person._id}`,
    person,
    isFirst: index === 0,
    isLast: index === people.length - 1,
  }));

/**
 * Lista completa de quem confirmou presença: primeiro quem é do curso de quem olha,
 * depois o resto. A seção de fora do curso só carrega depois que a do curso acaba.
 */
export const EventAttendeesScreen = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { summary, enabled, isLoading: summaryLoading } = useEventAttendance(id);
  const hasCourse = !!summary?.course;

  const course = usePaginatedQuery(
    api.eventAttendance.listAttendees,
    enabled && hasCourse ? { eventId: id!, section: 'course' } : 'skip',
    { initialNumItems: PAGE_SIZE }
  );
  const courseDone = !hasCourse || course.status === 'Exhausted';
  const others = usePaginatedQuery(
    api.eventAttendance.listAttendees,
    enabled && summary && courseDone ? { eventId: id!, section: 'others' } : 'skip',
    { initialNumItems: PAGE_SIZE }
  );

  const active = courseDone ? others : course;
  useAutoFillPagination({
    status: active.status,
    loadMore: active.loadMore,
    visibleCount: course.results.length + others.results.length,
    pageSize: PAGE_SIZE,
    minItems: 15,
    resetKey: `${id}-${courseDone}`,
  });

  const handleEndReached = useCallback(() => {
    if (active.status === 'CanLoadMore') active.loadMore(PAGE_SIZE);
  }, [active]);

  const ended = summary ? summary.endsAt < Date.now() : false;
  const items = useMemo<Item[]>(() => {
    if (!summary) return [];
    const list: Item[] = [];
    const othersCount = Math.max(0, summary.total - summary.sameCourse);
    if (hasCourse && course.results.length > 0) {
      list.push({
        kind: 'header',
        key: 'h-course',
        title: summary.course!,
        detail: t('attendance.people', { count: summary.sameCourse }),
        first: true,
      });
      list.push(...toPeople('course', course.results));
    }
    if (others.results.length > 0) {
      list.push({
        kind: 'header',
        key: 'h-others',
        title: hasCourse ? t('attendance.otherCourses') : t('attendance.everyone'),
        detail: t('attendance.people', { count: hasCourse ? othersCount : summary.total }),
        first: list.length === 0,
      });
      list.push(...toPeople('others', others.results));
    }
    return list;
  }, [summary, hasCourse, course.results, others.results, t]);

  const renderItem = useCallback(({ item }: { item: Item }) => {
    if (item.kind === 'header') {
      return (
        <SectionHeader
          className={item.first ? 'px-1' : 'mt-8 px-1'}
          title={item.title}
          detail={item.detail}
        />
      );
    }
    return <PersonRow person={item.person} isFirst={item.isFirst} isLast={item.isLast} />;
  }, []);

  // Query pulada também fica em 'LoadingFirstPage': só conta a seção que está rodando.
  const loading =
    summaryLoading || (!!summary && items.length === 0 && active.status === 'LoadingFirstPage');

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen options={{ title: t(ended ? 'attendance.titlePast' : 'attendance.title') }} />
      <FlatList
        {...LIST_PERF_PROPS}
        data={items}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="px-4 pt-4 pb-32"
        contentContainerStyle={items.length === 0 ? { flexGrow: 1 } : undefined}
        onEndReachedThreshold={0.5}
        onEndReached={handleEndReached}
        ListEmptyComponent={
          loading ? (
            <View className="h-24 items-center justify-center">
              <ActivityIndicator color={colors.grey} />
            </View>
          ) : !enabled ? (
            <EmptyState
              title={t('attendance.signInTitle')}
              subtitle={t('attendance.signInSubtitle')}
            />
          ) : !summary ? (
            <EmptyState title={t('events.notFound')} subtitle={t('events.notFoundSubtitle')} />
          ) : summary.listRemoved ? (
            <EmptyState
              title={t('attendance.listRemovedTitle')}
              subtitle={t('attendance.listRemovedSubtitle')}
            />
          ) : (
            <EmptyState
              title={t(ended ? 'attendance.emptyPastTitle' : 'attendance.emptyTitle')}
              subtitle={t(ended ? 'attendance.emptyPastSubtitle' : 'attendance.emptySubtitle')}
            />
          )
        }
        ListFooterComponent={
          active.status === 'LoadingMore' ? (
            <View className="h-16 items-center justify-center">
              <ActivityIndicator color={colors.grey} />
            </View>
          ) : items.length > 0 ? (
            <Text className="mt-2 px-4 text-[13px] leading-[18px] text-muted-foreground">
              {t('attendance.listHint')}
            </Text>
          ) : undefined
        }
      />
    </View>
  );
};

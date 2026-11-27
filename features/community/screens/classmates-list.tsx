import { memo, useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useConvexAuth, usePaginatedQuery, useQuery } from 'convex/react';
import { useTranslation } from 'react-i18next';

import { api } from '@/convex/_generated/api';
import { Text } from '@/ui/text';
import { groupedEdgeClass } from '@/ui/grouped-list';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { LIST_PERF_PROPS, useAutoFillPagination } from '@/utils/pagination';
import { ClassmateRow, type Classmate } from '../components/classmate-row';
import { RoomUnavailable } from '../components/room-unavailable';

const PAGE_SIZE = 20;

const keyExtractor = (mate: Classmate) => mate._id;

const ClassmateSeparator = () => (
  <View className="bg-card">
    <View className="ml-[60px] h-px bg-border" />
  </View>
);

const GroupedClassmateRow = memo(function GroupedClassmateRow({
  mate,
  isFirst,
  isLast,
}: {
  mate: Classmate;
  isFirst: boolean;
  isLast: boolean;
}) {
  return (
    <View className={groupedEdgeClass(isFirst, isLast)}>
      <ClassmateRow mate={mate} />
    </View>
  );
});

const useDebounced = (value: string, delay = 250) => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
};

/**
 * Todos os colegas da turma que aparecem na lista: paginados no modo padrão e com busca
 * sob demanda quando o usuário digita. Independente das datas da turma.
 */
export const ClassmatesListScreen = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const subject = useEnvironmentStore((state) =>
    state.subjects?.find((s) => s.id === id || s.code === id)
  );
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim());
  const isSearching = term.length > 0;

  const summary = useQuery(
    api.classrooms.getClassroomSummary,
    subject && isAuthenticated ? { subjectCode: subject.code, previewLimit: 0 } : 'skip'
  );
  const paginated = usePaginatedQuery(
    api.classrooms.listClassmates,
    subject && isAuthenticated && !isSearching ? { subjectCode: subject.code } : 'skip',
    { initialNumItems: PAGE_SIZE }
  );
  const searched = useQuery(
    api.classrooms.searchClassmates,
    subject && isAuthenticated && isSearching ? { subjectCode: subject.code, query: term } : 'skip'
  );

  const classmates: Classmate[] = isSearching ? (searched ?? []) : paginated.results;
  const listLength = classmates.length;

  useAutoFillPagination({
    status: isSearching ? 'Exhausted' : paginated.status,
    loadMore: paginated.loadMore,
    visibleCount: paginated.results.length,
    pageSize: PAGE_SIZE,
    minItems: 10,
    resetKey: subject?.code,
  });

  const handleLoadMore = useCallback(() => {
    if (!isSearching && paginated.status === 'CanLoadMore') {
      paginated.loadMore(PAGE_SIZE);
    }
  }, [isSearching, paginated]);

  const renderItem = useCallback(
    ({ item, index }: { item: Classmate; index: number }) => (
      <GroupedClassmateRow mate={item} isFirst={index === 0} isLast={index === listLength - 1} />
    ),
    [listLength]
  );

  const otherCount = Math.max(0, (summary?.classSize ?? 1) - 1);
  // `undefined` só é "carregando" quando a query roda de fato (sem login ela é pulada).
  const isLoading =
    (authLoading || isAuthenticated) &&
    (summary === undefined ||
      (isSearching ? searched === undefined : paginated.status === 'LoadingFirstPage'));

  if (!subject) return <RoomUnavailable />;

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen
        options={{
          title: summary
            ? t('subjectRoom.classTitle', { group: summary.classGroup })
            : (subject?.code ?? ''),
          headerSearchBarOptions: {
            placeholder: t('subjectRoom.searchClassmates'),
            hideWhenScrolling: false,
            onChangeText: (event) => setSearch(event.nativeEvent.text),
          },
        }}
      />
      <FlatList
        {...LIST_PERF_PROPS}
        data={classmates}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ItemSeparatorComponent={ClassmateSeparator}
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        contentContainerClassName="px-4 pb-32 pt-2"
        onEndReachedThreshold={0.5}
        onEndReached={handleLoadMore}
        ListHeaderComponent={
          summary && otherCount > 0 && !isSearching ? (
            <Text className="mb-3 px-1 text-[15px] text-muted-foreground">
              {t('subjectRoom.classSize', { count: otherCount })}
            </Text>
          ) : undefined
        }
        ListEmptyComponent={
          isLoading ? (
            <View className="h-24 items-center justify-center">
              <ActivityIndicator color={colors.grey} />
            </View>
          ) : (
            <View className="rounded-xl bg-card px-4 py-3">
              <Text className="text-[15px] text-muted-foreground">
                {!summary
                  ? t('subjectRoom.notEnrolled')
                  : isSearching
                    ? t('subjectRoom.noClassmatesFound')
                    : t('subjectRoom.noClassmates')}
              </Text>
            </View>
          )
        }
        ListFooterComponent={
          !isSearching && paginated.status === 'LoadingMore' ? (
            <View className="h-16 items-center justify-center">
              <ActivityIndicator color={colors.grey} />
            </View>
          ) : classmates.length > 0 && !isSearching ? (
            <Text className="mt-2 px-4 text-[13px] leading-[18px] text-muted-foreground">
              {t('subjectRoom.classmatesHint')}
            </Text>
          ) : undefined
        }
      />
    </View>
  );
};

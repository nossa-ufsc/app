import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { SettingsAction, TabHeader, TabHeaderAction, TabScreen } from '@/ui/tab-header';
import { useColorScheme } from '@/utils/use-color-scheme';
import { LIST_PERF_PROPS, useAutoFillPagination } from '@/utils/pagination';
import type { Event } from '@/types';
import { EVENTS_PAGE_SIZE, usePaginatedEvents } from '../hooks/use-events';
import { useSyncSavedEvents } from '../hooks/use-sync-saved-events';
import { EventCard } from '../components/event-card';
import { EventCategoryFilter } from '../components/event-category-filter';
import { EventsLoadingState } from '../components/events-loading-state';
import { EventsEmptyState } from '../components/events-empty-state';
import { sortEventsForList, type EventCategoryFilter as Filter } from '../utils/event-list';

const keyExtractor = (item: Event) => item.id;

export const EventsHome = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  // Filtro não persiste de propósito: começa em "Todos" a cada visita à aba.
  const [category, setCategory] = useState<Filter>('all');
  // `now` vem por minuto: estável para o `React.memo` do `EventCard`; o que já acabou não vem.
  const { results, now, status, loadMore, categories, categoriesLoaded, isLoading, refetch } =
    usePaginatedEvents(category);

  useSyncSavedEvents();

  const visible = useMemo(() => sortEventsForList(results, now), [results, now]);

  useAutoFillPagination({
    status,
    loadMore,
    visibleCount: visible.length,
    pageSize: EVENTS_PAGE_SIZE,
    resetKey: category,
  });

  // Se a categoria escolhida sumiu depois de um refetch, volta pra "Todos" de verdade
  // (só derivar o valor deixaria o estado velho reaparecer no próximo refetch).
  useEffect(() => {
    if (categoriesLoaded && category !== 'all' && !categories.includes(category)) {
      setCategory('all');
    }
  }, [categoriesLoaded, categories, category]);

  const handleAddPress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push('/new-event');
  }, []);

  const openEvent = useCallback((id: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({ pathname: '/event/[id]', params: { id } });
  }, []);

  const handleLoadMore = useCallback(() => {
    if (status === 'CanLoadMore') loadMore(EVENTS_PAGE_SIZE);
  }, [status, loadMore]);

  const renderItem = useCallback(
    ({ item }: { item: Event }) => (
      <EventCard event={item} now={now} onPress={() => openEvent(item.id)} />
    ),
    [now, openEvent]
  );

  const header = useMemo(
    () => (
      <EventCategoryFilter
        categories={categories}
        value={category}
        onChange={setCategory}
        className="-mx-4 pt-1"
      />
    ),
    [categories, category]
  );

  return (
    <TabScreen
      header={
        <TabHeader
          title={t('tabs.events')}
          right={
            <>
              <TabHeaderAction
                icon="add"
                size={30}
                label={t('events.newEvent')}
                onPress={handleAddPress}
              />
              <SettingsAction />
            </>
          }
        />
      }>
      {isLoading && categories.length === 0 ? (
        <EventsLoadingState />
      ) : !isLoading && visible.length === 0 && category === 'all' ? (
        <EventsEmptyState onAdd={handleAddPress} />
      ) : (
        <FlatList
          {...LIST_PERF_PROPS}
          data={visible}
          contentInsetAdjustmentBehavior="automatic"
          keyExtractor={keyExtractor}
          ListHeaderComponent={header}
          renderItem={renderItem}
          contentContainerClassName="gap-3 p-4 pb-28"
          showsVerticalScrollIndicator={false}
          refreshing={false}
          onRefresh={refetch}
          onEndReachedThreshold={0.5}
          onEndReached={handleLoadMore}
          ListEmptyComponent={
            isLoading ? (
              <View className="h-32 items-center justify-center">
                <ActivityIndicator color={colors.grey} />
              </View>
            ) : undefined
          }
          ListFooterComponent={
            status === 'LoadingMore' ? (
              <View className="h-16 items-center justify-center">
                <ActivityIndicator color={colors.grey} />
              </View>
            ) : undefined
          }
        />
      )}
    </TabScreen>
  );
};

import { useCallback } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { Stack } from 'expo-router';
import { useConvexAuth, usePaginatedQuery } from 'convex/react';
import { useTranslation } from 'react-i18next';

import { api } from '@/convex/_generated/api';
import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';
import { GroupSeparator } from '@/ui/grouped-list';
import { LIST_PERF_PROPS, useAutoFillPagination } from '@/utils/pagination';
import { GroupedPostRow, type FeedPost } from '../components/post-card';

const PAGE_SIZE = 15;
const keyExtractor = (post: FeedPost) => post._id;

export const SavedPostsScreen = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  const saved = usePaginatedQuery(
    api.posts.listSaved,
    isAuthenticated ? { compact: true } : 'skip',
    { initialNumItems: PAGE_SIZE }
  );

  const list = isAuthenticated ? saved.results : [];
  const listLength = list.length;
  const isLoading = authLoading || (isAuthenticated && saved.status === 'LoadingFirstPage');

  useAutoFillPagination({
    status: isAuthenticated ? saved.status : 'Exhausted',
    loadMore: saved.loadMore,
    visibleCount: listLength,
    pageSize: PAGE_SIZE,
  });

  const handleLoadMore = useCallback(() => {
    if (isAuthenticated && saved.status === 'CanLoadMore') saved.loadMore(PAGE_SIZE);
  }, [isAuthenticated, saved]);

  const renderItem = useCallback(
    ({ item, index }: { item: FeedPost; index: number }) => (
      <GroupedPostRow
        post={item}
        isFirst={index === 0}
        isLast={index === listLength - 1}
        showSubject
      />
    ),
    [listLength]
  );

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen options={{ title: t('community.saved.title') }} />
      <FlatList
        {...LIST_PERF_PROPS}
        data={list}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ItemSeparatorComponent={GroupSeparator}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="px-4 pb-32 pt-2"
        onEndReachedThreshold={0.5}
        onEndReached={handleLoadMore}
        ListEmptyComponent={
          isLoading ? (
            <View className="h-24 items-center justify-center">
              <ActivityIndicator color={colors.grey} />
            </View>
          ) : (
            <View className="rounded-xl bg-card px-4 py-3">
              <Text className="text-[17px] font-medium">{t('community.saved.emptyTitle')}</Text>
              <Text className="mt-0.5 text-[15px] text-muted-foreground">
                {t('community.saved.emptySubtitle')}
              </Text>
            </View>
          )
        }
        ListFooterComponent={
          saved.status === 'LoadingMore' ? (
            <View className="h-16 items-center justify-center">
              <ActivityIndicator color={colors.grey} />
            </View>
          ) : undefined
        }
      />
    </View>
  );
};

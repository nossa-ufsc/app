import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, TextInput, View } from 'react-native';
import { Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useConvexAuth, usePaginatedQuery } from 'convex/react';
import { useTranslation } from 'react-i18next';

import { api } from '@/convex/_generated/api';
import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';
import { GroupSeparator } from '@/ui/grouped-list';
import { LIST_PERF_PROPS, useAutoFillPagination } from '@/utils/pagination';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { GroupedPostRow, type FeedPost } from '../components/post-card';

const PAGE_SIZE = 15;
const keyExtractor = (post: FeedPost) => post._id;

const useDebounced = (value: string, delay = 300) => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
};

export const ForumSearchScreen = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  const campus = useEnvironmentStore((state) => state.campus);
  const [text, setText] = useState('');
  const query = useDebounced(text.trim());
  const activeQuery = isAuthenticated && query.length >= 2;

  const search = usePaginatedQuery(
    api.posts.searchPaginated,
    activeQuery ? { text: query, compact: true, campus: campus ?? undefined } : 'skip',
    { initialNumItems: PAGE_SIZE }
  );

  const list = activeQuery ? search.results : [];
  const listLength = list.length;
  const isLoading = authLoading || (activeQuery && search.status === 'LoadingFirstPage');

  useAutoFillPagination({
    status: activeQuery ? search.status : 'Exhausted',
    loadMore: search.loadMore,
    visibleCount: listLength,
    pageSize: PAGE_SIZE,
    resetKey: query,
  });

  const handleLoadMore = useCallback(() => {
    if (activeQuery && search.status === 'CanLoadMore') search.loadMore(PAGE_SIZE);
  }, [activeQuery, search]);

  const renderItem = useCallback(
    ({ item, index }: { item: FeedPost; index: number }) => (
      <GroupedPostRow post={item} isFirst={index === 0} isLast={index === listLength - 1} />
    ),
    [listLength]
  );

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen options={{ title: t('community.search.title') }} />
      {/* Campo de busca fora do FlatList para não perder foco nem remontar a cada página. */}
      <View className="px-4 pt-2 pb-3">
        <View className="h-11 flex-row items-center gap-2 rounded-xl bg-gray-500/10 px-3">
          <Ionicons name="search" size={17} color={colors.grey} />
          <TextInput
            value={text}
            onChangeText={setText}
            autoFocus
            returnKeyType="search"
            clearButtonMode="while-editing"
            placeholder={t('community.search.placeholder')}
            placeholderTextColor={colors.grey}
            className="flex-1 text-[17px] text-foreground"
          />
        </View>
      </View>
      <FlatList
        {...LIST_PERF_PROPS}
        data={list}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ItemSeparatorComponent={GroupSeparator}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="px-4 pt-1 pb-32"
        onEndReachedThreshold={0.5}
        onEndReached={handleLoadMore}
        ListEmptyComponent={
          query.length < 2 ? (
            <Text className="px-1 text-[15px] text-muted-foreground">
              {t('community.search.hint')}
            </Text>
          ) : isLoading ? (
            <View className="h-24 items-center justify-center">
              <ActivityIndicator color={colors.grey} />
            </View>
          ) : (
            <Text className="px-1 text-[15px] text-muted-foreground">
              {t('community.search.empty', { query })}
            </Text>
          )
        }
        ListFooterComponent={
          activeQuery && search.status === 'LoadingMore' ? (
            <View className="h-16 items-center justify-center">
              <ActivityIndicator color={colors.grey} />
            </View>
          ) : undefined
        }
      />
    </View>
  );
};

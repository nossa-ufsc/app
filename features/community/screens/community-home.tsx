import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  Text as RNText,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as DropdownMenu from 'zeego/dropdown-menu';
import { useConvexAuth, usePaginatedQuery } from 'convex/react';
import { useTranslation } from 'react-i18next';
import { MMKV, useMMKVBoolean } from 'react-native-mmkv';

import { api } from '@/convex/_generated/api';
import { Text } from '@/ui/text';
import { SubjectCode } from '@/ui/subject-code';
import { SectionHeader } from '@/ui/section-header';
import { GroupSeparator } from '@/ui/grouped-list';
import { useBrand } from '@/theme/brand';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { getActiveSubjects } from '@/utils/subjects';
import { cn } from '@/utils/cn';
import { LIST_PERF_PROPS, useAutoFillPagination } from '@/utils/pagination';
import { GroupedPostRow, type FeedPost } from '../components/post-card';
import { GENERAL_FLAIRS } from '../utils/community';
import { CAMPUS_LABELS } from '@/features/settings/utils/const';
import { animateNextLayout } from '@/utils/reduce-motion';
import { useCommunitySessionMissing } from '@/utils/convex-auth';
import { CommunitySessionExpired } from '../components/community-session-expired';

const uiStorage = new MMKV({ id: 'community-ui' });

type Sort = 'hot' | 'new' | 'top';
const PAGE_SIZE = 15;
const SORTS: Sort[] = ['hot', 'new', 'top'];

const keyExtractor = (post: FeedPost) => post._id;

export const CommunityHome = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  const sessionMissing = useCommunitySessionMissing();
  const subjects = useEnvironmentStore((state) => state.subjects);
  // Seção "Suas salas" recolhida ou não; fica salva entre aberturas do app.
  const [roomsCollapsed = false, setRoomsCollapsed] = useMMKVBoolean(
    'community.roomsCollapsed',
    uiStorage
  );
  const activeSubjects = useMemo(() => getActiveSubjects(subjects ?? []), [subjects]);

  const [sort, setSort] = useState<Sort>('hot');
  const [flair, setFlair] = useState<string | undefined>(undefined);
  const viewingCampus = useEnvironmentStore((state) => state.campus) ?? undefined;
  const homeCampus = useEnvironmentStore((state) => state.homeCampus);
  // Fórum de outro campus: só leitura (o servidor recusa post, comentário e voto).
  const readOnlyCampus = !!homeCampus && !!viewingCampus && viewingCampus !== homeCampus;

  const general = usePaginatedQuery(
    api.posts.listGeneral,
    isAuthenticated && sort !== 'top'
      ? { sort, flair, compact: true, campus: viewingCampus }
      : 'skip',
    { initialNumItems: PAGE_SIZE }
  );
  const top = usePaginatedQuery(
    api.posts.listTopWeekPaginated,
    isAuthenticated && sort === 'top' ? { flair, compact: true, campus: viewingCampus } : 'skip',
    { initialNumItems: PAGE_SIZE }
  );

  const feed = sort === 'top' ? top : general;
  const list = isAuthenticated ? feed.results : [];
  // `usePaginatedQuery(..., 'skip')` fica em `LoadingFirstPage`; só mostramos spinner se há sessão.
  const isLoading = authLoading || (isAuthenticated && feed.status === 'LoadingFirstPage');

  useAutoFillPagination({
    status: isAuthenticated ? feed.status : 'Exhausted',
    loadMore: feed.loadMore,
    visibleCount: list.length,
    pageSize: PAGE_SIZE,
    resetKey: `${sort}:${flair ?? ''}:${viewingCampus ?? ''}`,
  });

  const handleLoadMore = useCallback(() => {
    if (isAuthenticated && feed.status === 'CanLoadMore') feed.loadMore(PAGE_SIZE);
  }, [isAuthenticated, feed]);

  const listLength = list.length;
  const renderItem = useCallback(
    ({ item, index }: { item: FeedPost; index: number }) => (
      <GroupedPostRow post={item} isFirst={index === 0} isLast={index === listLength - 1} />
    ),
    [listLength]
  );

  const header = useMemo(
    () => (
      <View className="gap-8 pb-4">
        <View className="flex-row items-center gap-3">
          <Pressable
            accessibilityRole="search"
            onPress={() => router.push('/forum-search')}
            className="h-10 flex-1 flex-row items-center gap-2 rounded-xl bg-gray-500/10 px-3">
            <Ionicons name="search" size={17} color={colors.grey} />
            <Text className="text-[17px] text-muted-foreground">
              {t('community.search.placeholder')}
            </Text>
          </Pressable>
          <Pressable
            accessibilityLabel={t('community.saved.title')}
            hitSlop={8}
            onPress={() => router.push('/saved-posts')}
            className="active:opacity-50">
            <Ionicons name="bookmark-outline" size={22} color={brand.ink} />
          </Pressable>
        </View>

        {activeSubjects.length > 0 ? (
          <View>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: !roomsCollapsed }}
              onPress={() => {
                Haptics.selectionAsync();
                animateNextLayout();
                setRoomsCollapsed(!roomsCollapsed);
              }}
              className={cn(
                'flex-row items-center gap-1.5 px-1 active:opacity-60',
                !roomsCollapsed && 'mb-3'
              )}>
              <SectionHeader
                className="mb-0 flex-1"
                title={t('community.mySubjects')}
                detail={t('community.subjectRoomsCount', { count: activeSubjects.length })}
              />
              <Ionicons
                name="chevron-down"
                size={16}
                color={colors.grey}
                style={{ transform: [{ rotate: roomsCollapsed ? '-90deg' : '0deg' }] }}
              />
            </Pressable>
            {roomsCollapsed ? null : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                className="-mx-4"
                contentContainerClassName="gap-3 px-4">
                {activeSubjects.map((subject) => (
                  <Pressable
                    key={subject.id}
                    onPress={() => {
                      Haptics.selectionAsync();
                      router.push({ pathname: '/room/[id]', params: { id: subject.id } });
                    }}
                    className="w-40 rounded-xl bg-card px-4 py-3 active:opacity-70"
                    style={{ borderCurve: 'continuous' }}>
                    <SubjectCode code={subject.code} />
                    <Text className="mt-1 text-[15px] leading-5" numberOfLines={2}>
                      {subject.name}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}
          </View>
        ) : null}

        <View className="gap-3">
          <View className="flex-row items-center justify-between px-1">
            <DropdownMenu.Root>
              <DropdownMenu.Trigger>
                <Pressable
                  accessibilityLabel={t('community.sortLabel')}
                  hitSlop={10}
                  className="flex-row items-center gap-1">
                  <RNText className="text-[17px] font-semibold text-foreground">
                    {t(`community.sort.${sort}`)}
                    {flair ? (
                      <RNText className="font-normal text-muted-foreground">
                        {` · ${t(`community.flairs.${flair}`)}`}
                      </RNText>
                    ) : null}
                  </RNText>
                  <Ionicons name="chevron-down" size={14} color={colors.grey} />
                </Pressable>
              </DropdownMenu.Trigger>
              <DropdownMenu.Content>
                {SORTS.map((key) => (
                  <DropdownMenu.CheckboxItem
                    key={key}
                    value={sort === key}
                    onValueChange={() => setSort(key)}>
                    <DropdownMenu.ItemTitle>{t(`community.sort.${key}`)}</DropdownMenu.ItemTitle>
                  </DropdownMenu.CheckboxItem>
                ))}
                <DropdownMenu.Sub>
                  <DropdownMenu.SubTrigger key="filter">
                    <DropdownMenu.ItemTitle>{t('community.filter')}</DropdownMenu.ItemTitle>
                  </DropdownMenu.SubTrigger>
                  <DropdownMenu.SubContent>
                    {[undefined, ...GENERAL_FLAIRS].map((key) => (
                      <DropdownMenu.CheckboxItem
                        key={key ?? 'all'}
                        value={flair === key}
                        onValueChange={() => setFlair(key)}>
                        <DropdownMenu.ItemTitle>
                          {key ? t(`community.flairs.${key}`) : t('community.allFlairs')}
                        </DropdownMenu.ItemTitle>
                      </DropdownMenu.CheckboxItem>
                    ))}
                  </DropdownMenu.SubContent>
                </DropdownMenu.Sub>
              </DropdownMenu.Content>
            </DropdownMenu.Root>
          </View>
          {readOnlyCampus ? (
            <Text className="px-1 text-[15px] leading-5 text-muted-foreground">
              {t('community.otherCampusNotice', {
                campus: CAMPUS_LABELS[viewingCampus!],
                home: CAMPUS_LABELS[homeCampus!],
              })}
            </Text>
          ) : null}
        </View>
      </View>
    ),
    [
      activeSubjects,
      brand.ink,
      colors.grey,
      flair,
      homeCampus,
      readOnlyCampus,
      roomsCollapsed,
      setRoomsCollapsed,
      sort,
      t,
      viewingCampus,
    ]
  );

  return (
    <View className="flex-1 bg-background">
      <FlatList
        {...LIST_PERF_PROPS}
        data={list}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ItemSeparatorComponent={GroupSeparator}
        ListHeaderComponent={header}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="px-4 pt-2 pb-32"
        onEndReachedThreshold={0.5}
        onEndReached={handleLoadMore}
        ListEmptyComponent={
          sessionMissing ? (
            <CommunitySessionExpired />
          ) : isLoading ? (
            <View className="h-32 items-center justify-center">
              <ActivityIndicator color={colors.grey} />
            </View>
          ) : (
            <View className="rounded-xl bg-card px-4 py-3">
              <Text className="text-[17px]">{t('community.emptyTitle')}</Text>
              <Text className="mt-0.5 text-[15px] text-muted-foreground">
                {t('community.emptySubtitle')}
              </Text>
            </View>
          )
        }
        ListFooterComponent={
          feed.status === 'LoadingMore' ? (
            <View className="h-16 items-center justify-center">
              <ActivityIndicator color={colors.grey} />
            </View>
          ) : undefined
        }
      />
    </View>
  );
};

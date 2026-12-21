import { useCallback, useEffect, useMemo } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as DropdownMenu from 'zeego/dropdown-menu';
import { useConvexAuth, usePaginatedQuery } from 'convex/react';
import { useTranslation } from 'react-i18next';

import { api } from '@/convex/_generated/api';
import { Text } from '@/ui/text';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { TextTabs } from '@/ui/text-tabs';
import { useBrand } from '@/theme/brand';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { getActiveSubjects } from '@/utils/subjects';
import { LIST_PERF_PROPS, useAutoFillPagination } from '@/utils/pagination';
import { useHideOnScroll } from '@/utils/use-hide-on-scroll';
import { PostCard, PostSeparator, type FeedPost } from '../components/post-card';
import { PostFeedSkeleton } from '../components/post-skeleton';
import { GENERAL_FLAIRS, SUBJECT_FLAIRS } from '../utils/community';
import {
  SCOPE_SORTS,
  useCommunityFeedStore,
  type FeedScope,
  type FeedSort,
} from '../utils/feed-store';
import { CAMPUS_LABELS } from '@/features/settings/utils/const';
import { useCommunitySessionMissing } from '@/utils/convex-auth';
import { CommunitySessionExpired } from '../components/community-session-expired';

const PAGE_SIZE = 15;
/** Altura da barra antes de medir (respiro + linha das abas): evita pulo no primeiro quadro. */
const BAR_HEIGHT = 60;
const LIST_STYLE = { flex: 1 } as const;
const LIST_CONTENT_STYLE = { flexGrow: 1, paddingHorizontal: 16, paddingBottom: 128 } as const;

const keyExtractor = (post: FeedPost) => post._id;

/** Filtro ligado no feed: pílula pequena no azul da marca, que sai ao tocar. */
const FilterChip = ({
  label,
  clearLabel,
  onClear,
}: {
  label: string;
  clearLabel: string;
  onClear: () => void;
}) => {
  const brand = useBrand();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${clearLabel}: ${label}`}
      hitSlop={6}
      onPress={onClear}
      className="h-7 max-w-full flex-row items-center gap-1 rounded-full pr-2 pl-3 active:opacity-60"
      style={{ borderCurve: 'continuous', backgroundColor: brand.tint }}>
      <Text
        className="shrink text-[13px] font-medium"
        style={{ color: brand.ink }}
        numberOfLines={1}>
        {label}
      </Text>
      <Ionicons name="close" size={14} color={brand.ink} />
    </Pressable>
  );
};

/**
 * Comunidade: fórum do campus ou o feed de todas as salas da pessoa ("Minhas turmas"),
 * com ordem, categoria e atalho das salas num único menu. Busca e salvos ficam no header.
 */
export const CommunityHome = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  const sessionMissing = useCommunitySessionMissing();
  const subjects = useEnvironmentStore((state) => state.subjects);
  const activeSubjects = useMemo(() => getActiveSubjects(subjects ?? []), [subjects]);
  const subjectCodes = useMemo(() => activeSubjects.map((s) => s.code), [activeSubjects]);
  const hasSubjects = activeSubjects.length > 0;

  const storedScope = useCommunityFeedStore((state) => state.scope);
  const sort = useCommunityFeedStore((state) => state.sort);
  const flair = useCommunityFeedStore((state) => state.flair);
  const setScope = useCommunityFeedStore((state) => state.setScope);
  const setSort = useCommunityFeedStore((state) => state.setSort);
  const setFlair = useCommunityFeedStore((state) => state.setFlair);
  const storedRoom = useCommunityFeedStore((state) => state.room);
  const setRoom = useCommunityFeedStore((state) => state.setRoom);
  // Sem matérias não há "Minhas turmas": fica no campus mesmo com o escopo salvo.
  const scope: FeedScope = hasSubjects ? storedScope : 'campus';
  const subjectsScope = scope === 'subjects';
  // Sala filtrada em "Minhas turmas"; se a matéria saiu da grade, o filtro deixa de valer.
  const roomSubject = subjectsScope
    ? activeSubjects.find((subject) => subject.code === storedRoom)
    : undefined;
  const room = roomSubject?.code;
  const feedCodes = useMemo(() => (room ? [room] : subjectCodes), [room, subjectCodes]);
  // Saiu de todas as matérias: volta o escopo salvo para o campus (e com ele a categoria e
  // a ordenação, que não valem nos dois).
  useEffect(() => {
    if (subjects !== null && !hasSubjects && storedScope === 'subjects') setScope('campus');
  }, [hasSubjects, setScope, storedScope, subjects]);

  const viewingCampus = useEnvironmentStore((state) => state.campus) ?? undefined;
  const homeCampus = useEnvironmentStore((state) => state.homeCampus);
  // Fórum de outro campus: só leitura (o servidor recusa post, comentário e voto).
  const readOnlyCampus = !!homeCampus && !!viewingCampus && viewingCampus !== homeCampus;
  const canPost = subjectsScope || !readOnlyCampus;

  const general = usePaginatedQuery(
    api.posts.listGeneral,
    isAuthenticated && !subjectsScope && sort !== 'top'
      ? { sort, flair, compact: true, campus: viewingCampus }
      : 'skip',
    { initialNumItems: PAGE_SIZE }
  );
  const top = usePaginatedQuery(
    api.posts.listTopWeekPaginated,
    isAuthenticated && !subjectsScope && sort === 'top'
      ? { flair, compact: true, campus: viewingCampus }
      : 'skip',
    { initialNumItems: PAGE_SIZE }
  );
  const mine = usePaginatedQuery(
    api.posts.listMySubjects,
    isAuthenticated && subjectsScope
      ? { subjectCodes: feedCodes, sort: sort === 'top' ? 'new' : sort, flair, compact: true }
      : 'skip',
    { initialNumItems: PAGE_SIZE }
  );

  const feed = subjectsScope ? mine : sort === 'top' ? top : general;
  // As páginas de "Minhas turmas" são intercaladas no servidor; com "Em alta" um post
  // pode subir de uma página para a anterior e aparecer duas vezes por um instante.
  const list = useMemo(() => {
    if (!isAuthenticated) return [];
    const seen = new Set<string>();
    return feed.results.filter((post) => {
      if (seen.has(post._id)) return false;
      seen.add(post._id);
      return true;
    });
  }, [feed.results, isAuthenticated]);
  // `usePaginatedQuery(..., 'skip')` fica em `LoadingFirstPage`; só mostramos o esqueleto se há sessão.
  const isLoading = authLoading || (isAuthenticated && feed.status === 'LoadingFirstPage');

  useAutoFillPagination({
    status: isAuthenticated ? feed.status : 'Exhausted',
    loadMore: feed.loadMore,
    visibleCount: list.length,
    pageSize: PAGE_SIZE,
    resetKey: `${scope}:${sort}:${flair ?? ''}:${viewingCampus ?? ''}:${feedCodes.join(',')}`,
  });

  const handleLoadMore = useCallback(() => {
    if (isAuthenticated && feed.status === 'CanLoadMore') feed.loadMore(PAGE_SIZE);
  }, [isAuthenticated, feed]);

  const renderItem = useCallback(
    ({ item }: { item: FeedPost }) => <PostCard post={item} showSubject={subjectsScope} />,
    [subjectsScope]
  );

  const changeScope = useCallback(
    (next: FeedScope) => {
      setScope(next);
    },
    [setScope]
  );

  const pickFlair = useCallback(
    (next: string | undefined) => {
      if (next === flair) return;
      Haptics.selectionAsync();
      setFlair(next);
    },
    [flair, setFlair]
  );

  const pickRoom = useCallback(
    (next: string | undefined) => {
      if (next === room) return;
      Haptics.selectionAsync();
      setRoom(next);
    },
    [room, setRoom]
  );

  const clearFilters = useCallback(() => {
    Haptics.selectionAsync();
    setFlair(undefined);
    if (subjectsScope) setRoom(undefined);
  }, [setFlair, setRoom, subjectsScope]);

  const createPost = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({
      pathname: '/new-post',
      params: {
        scope: subjectsScope ? 'subject' : 'general',
        ...(room ? { subjectCode: room } : {}),
        ...(flair ? { flair } : {}),
      },
    });
  }, [flair, room, subjectsScope]);

  const flairs: readonly string[] = subjectsScope ? SUBJECT_FLAIRS : GENERAL_FLAIRS;
  const sorts = SCOPE_SORTS[scope];
  const campusLabel = viewingCampus ? CAMPUS_LABELS[viewingCampus] : t('community.scope.campus');

  const filtered = !!flair || !!room;

  const bar = useMemo(
    () => (
      <>
        <View className="flex-row items-center gap-3">
          {hasSubjects ? (
            <TextTabs
              className="flex-1"
              accessibilityLabel={t('community.scope.label')}
              options={[
                { value: 'campus', label: campusLabel },
                { value: 'subjects', label: t('community.scope.subjects') },
              ]}
              value={scope}
              onChange={changeScope}
            />
          ) : (
            <Text className="flex-1 px-1 text-[17px] font-semibold" numberOfLines={1}>
              {campusLabel}
            </Text>
          )}

          <DropdownMenu.Root>
            <DropdownMenu.Trigger>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('community.filterMenu')}
                hitSlop={6}
                className="h-9 w-9 items-center justify-center rounded-full bg-card active:opacity-70">
                <Ionicons
                  name="options-outline"
                  size={19}
                  color={filtered ? colors.primary : colors.foreground}
                />
              </Pressable>
            </DropdownMenu.Trigger>
            <DropdownMenu.Content>
              <DropdownMenu.Group>
                {sorts.map((key: FeedSort) => (
                  <DropdownMenu.CheckboxItem
                    key={key}
                    value={sort === key}
                    onValueChange={() => setSort(key)}>
                    <DropdownMenu.ItemTitle>{t(`community.sort.${key}`)}</DropdownMenu.ItemTitle>
                  </DropdownMenu.CheckboxItem>
                ))}
              </DropdownMenu.Group>
              <DropdownMenu.Group>
                <DropdownMenu.Sub>
                  <DropdownMenu.SubTrigger key="flair">
                    <DropdownMenu.ItemTitle>{t('community.filter')}</DropdownMenu.ItemTitle>
                  </DropdownMenu.SubTrigger>
                  <DropdownMenu.SubContent>
                    {[undefined, ...flairs].map((key) => (
                      <DropdownMenu.CheckboxItem
                        key={key ?? 'all'}
                        value={flair === key}
                        onValueChange={() => pickFlair(key)}>
                        <DropdownMenu.ItemTitle>
                          {key ? t(`community.flairs.${key}`) : t('community.allFlairs')}
                        </DropdownMenu.ItemTitle>
                      </DropdownMenu.CheckboxItem>
                    ))}
                  </DropdownMenu.SubContent>
                </DropdownMenu.Sub>
                {subjectsScope ? (
                  <DropdownMenu.Sub>
                    <DropdownMenu.SubTrigger key="rooms">
                      <DropdownMenu.ItemTitle>{t('community.filterRoom')}</DropdownMenu.ItemTitle>
                    </DropdownMenu.SubTrigger>
                    <DropdownMenu.SubContent>
                      <DropdownMenu.CheckboxItem
                        key="all"
                        value={!room}
                        onValueChange={() => pickRoom(undefined)}>
                        <DropdownMenu.ItemTitle>{t('community.allRooms')}</DropdownMenu.ItemTitle>
                      </DropdownMenu.CheckboxItem>
                      {activeSubjects.map((subject) => (
                        <DropdownMenu.CheckboxItem
                          key={subject.id}
                          value={room === subject.code}
                          onValueChange={() => pickRoom(subject.code)}>
                          <DropdownMenu.ItemTitle>{subject.name}</DropdownMenu.ItemTitle>
                        </DropdownMenu.CheckboxItem>
                      ))}
                    </DropdownMenu.SubContent>
                  </DropdownMenu.Sub>
                ) : null}
              </DropdownMenu.Group>
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        </View>

        {filtered ? (
          <View className="mt-3 flex-row flex-wrap items-center gap-2">
            {roomSubject ? (
              <FilterChip
                label={roomSubject.name}
                clearLabel={t('community.emptyFlair.clear')}
                onClear={() => pickRoom(undefined)}
              />
            ) : null}
            {flair ? (
              <FilterChip
                label={t(`community.flairs.${flair}`)}
                clearLabel={t('community.emptyFlair.clear')}
                onClear={() => pickFlair(undefined)}
              />
            ) : null}
          </View>
        ) : null}
      </>
    ),
    [
      activeSubjects,
      campusLabel,
      changeScope,
      colors.foreground,
      colors.primary,
      filtered,
      flair,
      flairs,
      hasSubjects,
      pickFlair,
      pickRoom,
      room,
      roomSubject,
      scope,
      setSort,
      sort,
      sorts,
      subjectsScope,
      t,
    ]
  );

  // A barra (abas + filtros) fica presa no topo: some ao rolar para baixo e volta ao subir.
  const { barHeight, barStyle, onBarLayout, onScroll, reveal } = useHideOnScroll(BAR_HEIGHT);
  useEffect(() => {
    reveal();
  }, [reveal, scope, flair, room]);

  const notice =
    readOnlyCampus && !subjectsScope ? (
      <Text className="px-1 pb-4 text-[15px] leading-5 text-muted-foreground">
        {t('community.otherCampusNotice', {
          campus: CAMPUS_LABELS[viewingCampus!],
          home: CAMPUS_LABELS[homeCampus!],
        })}
      </Text>
    ) : null;

  const empty = sessionMissing ? (
    <CommunitySessionExpired />
  ) : isLoading ? (
    <PostFeedSkeleton />
  ) : filtered ? (
    <EmptyState
      title={t('community.emptyFlair.title', {
        flair: flair ? t(`community.flairs.${flair}`) : roomSubject?.name,
      })}
      subtitle={
        !flair
          ? t('community.emptyRoom')
          : subjectsScope
            ? t('community.emptyFlair.subtitleSubjects')
            : t('community.emptyFlair.subtitleCampus')
      }>
      <View className="mt-5 flex-row gap-3">
        <Button variant="tonal" size="md" onPress={clearFilters}>
          {t('community.emptyFlair.clear')}
        </Button>
        {canPost ? (
          <Button variant="primary" size="md" onPress={createPost}>
            {t('community.emptyFlair.create')}
          </Button>
        ) : null}
      </View>
    </EmptyState>
  ) : (
    <EmptyState
      title={subjectsScope ? t('community.emptySubjects.title') : t('community.emptyTitle')}
      subtitle={
        subjectsScope ? t('community.emptySubjects.subtitle') : t('community.emptySubtitle')
      }
    />
  );

  return (
    <View className="flex-1 overflow-hidden bg-background">
      <Animated.FlatList
        {...LIST_PERF_PROPS}
        style={LIST_STYLE}
        data={list}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ItemSeparatorComponent={PostSeparator}
        ListHeaderComponent={notice ?? undefined}
        contentInsetAdjustmentBehavior="automatic"
        onScroll={onScroll}
        scrollEventThrottle={16}
        scrollIndicatorInsets={{ top: barHeight }}
        // `flexGrow`: o estado vazio ocupa o resto da tela e fica no meio dele.
        contentContainerStyle={[LIST_CONTENT_STYLE, { paddingTop: barHeight }]}
        onEndReachedThreshold={0.5}
        onEndReached={handleLoadMore}
        ListEmptyComponent={empty}
        ListFooterComponent={
          feed.status === 'LoadingMore' ? (
            <View className="h-16 items-center justify-center">
              <ActivityIndicator color={colors.grey} />
            </View>
          ) : undefined
        }
      />
      <Animated.View
        onLayout={onBarLayout}
        style={barStyle}
        className="absolute top-0 right-0 left-0 bg-background px-4 pt-2 pb-4">
        {bar}
      </Animated.View>
    </View>
  );
};

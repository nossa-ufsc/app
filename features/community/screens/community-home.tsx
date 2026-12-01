import { useCallback, useEffect, useMemo } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  Text as RNText,
  ScrollView,
  View,
} from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as DropdownMenu from 'zeego/dropdown-menu';
import { useConvexAuth, usePaginatedQuery } from 'convex/react';
import { useTranslation } from 'react-i18next';

import { api } from '@/convex/_generated/api';
import { Text } from '@/ui/text';
import { Button } from '@/ui/button';
import { SegmentedControl } from '@/ui/segmented-control';
import { useBrand } from '@/theme/brand';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { getActiveSubjects } from '@/utils/subjects';
import { cn } from '@/utils/cn';
import { LIST_PERF_PROPS, useAutoFillPagination } from '@/utils/pagination';
import { isReduceMotionEnabled } from '@/utils/reduce-motion';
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
import { CommunityTabHeader } from '../components/community-tab-header';
import { TabScreen } from '@/ui/tab-header';

const PAGE_SIZE = 15;

const keyExtractor = (post: FeedPost) => post._id;

/** Categoria na faixa rolável do fórum do campus. */
const FlairChip = ({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) => {
  const brand = useBrand();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      className={cn(
        'h-8 flex-row items-center rounded-full px-3.5 active:opacity-70',
        !selected && 'bg-card'
      )}
      style={[{ borderCurve: 'continuous' }, selected ? { backgroundColor: brand.tint } : null]}>
      <Text
        className={cn('text-[15px]', selected ? 'font-semibold' : 'text-foreground')}
        style={selected ? { color: brand.ink } : undefined}>
        {label}
      </Text>
    </Pressable>
  );
};

/** Atalho para uma sala na faixa rolável de "Minhas turmas". */
const RoomChip = ({
  label,
  onPress,
  accessibilityHint,
  chevronColor,
}: {
  label: string;
  onPress: () => void;
  accessibilityHint?: string;
  chevronColor: string;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityHint={accessibilityHint}
    onPress={onPress}
    className="h-8 flex-row items-center gap-1 rounded-full bg-card px-3.5 active:opacity-70"
    style={{ borderCurve: 'continuous' }}>
    <Text className="text-[15px] text-foreground" numberOfLines={1}>
      {label}
    </Text>
    <Ionicons name="chevron-forward" size={13} color={chevronColor} />
  </Pressable>
);

const PILLS_EASING = Easing.bezier(0.22, 1, 0.36, 1);
const PILLS_SHIFT = 24;

/**
 * Alterna entre a faixa de categorias do campus e a faixa de salas no mesmo espaço
 * fixo (`h-8`), com deslize direcional sincronizado ao SegmentedControl e sem mexer
 * na altura do header.
 */
const PillsDeck = ({
  showRooms,
  subjects,
  chevronColor,
  flair,
  onPickFlair,
}: {
  showRooms: boolean;
  subjects: ReturnType<typeof getActiveSubjects>;
  chevronColor: string;
  flair: string | undefined;
  onPickFlair: (next: string | undefined) => void;
}) => {
  const { t } = useTranslation();
  const progress = useSharedValue(showRooms ? 1 : 0);

  useEffect(() => {
    const target = showRooms ? 1 : 0;
    if (isReduceMotionEnabled()) {
      progress.value = target;
      return;
    }
    progress.value = withTiming(target, { duration: 240, easing: PILLS_EASING });
  }, [progress, showRooms]);

  const flairsStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.55], [1, 0], Extrapolation.CLAMP),
    transform: [
      { translateX: interpolate(progress.value, [0, 1], [0, -PILLS_SHIFT]) },
      { scale: interpolate(progress.value, [0, 1], [1, 0.97]) },
    ],
  }));

  const roomsStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.45, 1], [0, 1], Extrapolation.CLAMP),
    transform: [
      { translateX: interpolate(progress.value, [0, 1], [PILLS_SHIFT, 0]) },
      { scale: interpolate(progress.value, [0, 1], [0.97, 1]) },
    ],
  }));

  return (
    <View className="relative -mx-4 mt-3 h-8 overflow-hidden">
      <Animated.View
        style={flairsStyle}
        className="absolute inset-0"
        pointerEvents={showRooms ? 'none' : 'auto'}
        accessibilityElementsHidden={showRooms}
        importantForAccessibility={showRooms ? 'no-hide-descendants' : 'auto'}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="gap-2 px-4">
          <FlairChip
            label={t('community.allFlairs')}
            selected={!flair}
            onPress={() => onPickFlair(undefined)}
          />
          {GENERAL_FLAIRS.map((key) => (
            <FlairChip
              key={key}
              label={t(`community.flairs.${key}`)}
              selected={flair === key}
              onPress={() => onPickFlair(key)}
            />
          ))}
        </ScrollView>
      </Animated.View>

      <Animated.View
        style={roomsStyle}
        className="absolute inset-0"
        pointerEvents={showRooms ? 'auto' : 'none'}
        accessibilityElementsHidden={!showRooms}
        importantForAccessibility={showRooms ? 'auto' : 'no-hide-descendants'}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="gap-2 px-4">
          {subjects.map((subject) => (
            <RoomChip
              key={subject.id}
              label={subject.name}
              chevronColor={chevronColor}
              accessibilityHint={subject.code}
              onPress={() => {
                Haptics.selectionAsync();
                router.push({ pathname: '/room/[id]', params: { id: subject.id } });
              }}
            />
          ))}
        </ScrollView>
      </Animated.View>
    </View>
  );
};

/**
 * Comunidade: fórum do campus ou o feed de todas as salas da pessoa ("Minhas turmas"),
 * com as categorias à mostra logo abaixo. Busca e salvos ficam no header.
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
  // Sem matérias não há "Minhas turmas": fica no campus mesmo com o escopo salvo.
  const scope: FeedScope = hasSubjects ? storedScope : 'campus';
  const subjectsScope = scope === 'subjects';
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
      ? { subjectCodes, sort: sort === 'top' ? 'new' : sort, flair, compact: true }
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
    resetKey: `${scope}:${sort}:${flair ?? ''}:${viewingCampus ?? ''}:${subjectCodes.join(',')}`,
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

  const createPost = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({
      pathname: '/new-post',
      params: {
        scope: subjectsScope ? 'subject' : 'general',
        ...(flair ? { flair } : {}),
      },
    });
  }, [flair, subjectsScope]);

  const flairs: readonly string[] = subjectsScope ? SUBJECT_FLAIRS : GENERAL_FLAIRS;
  const sorts = SCOPE_SORTS[scope];
  const campusLabel = viewingCampus ? CAMPUS_LABELS[viewingCampus] : t('community.scope.campus');

  const header = useMemo(
    () => (
      <View className="pb-4">
        {hasSubjects ? (
          <SegmentedControl
            accessibilityLabel={t('community.scope.label')}
            options={[
              { value: 'campus', label: campusLabel },
              { value: 'subjects', label: t('community.scope.subjects') },
            ]}
            value={scope}
            onChange={changeScope}
          />
        ) : null}

        {hasSubjects ? (
          <PillsDeck
            showRooms={subjectsScope}
            subjects={activeSubjects}
            chevronColor={colors.grey}
            flair={flair}
            onPickFlair={pickFlair}
          />
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="-mx-4"
            contentContainerClassName="gap-2 px-4">
            <FlairChip
              label={t('community.allFlairs')}
              selected={!flair}
              onPress={() => pickFlair(undefined)}
            />
            {GENERAL_FLAIRS.map((key) => (
              <FlairChip
                key={key}
                label={t(`community.flairs.${key}`)}
                selected={flair === key}
                onPress={() => pickFlair(key)}
              />
            ))}
          </ScrollView>
        )}

        <View
          className={cn('flex-row items-center px-1', (hasSubjects || !subjectsScope) && 'mt-4')}>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger>
              <Pressable
                accessibilityLabel={t('community.sortLabel')}
                hitSlop={10}
                className="flex-row items-center gap-1">
                <RNText className="text-[15px] font-semibold text-foreground">
                  {t(`community.sort.${sort}`)}
                  {subjectsScope && flair ? (
                    <RNText className="font-normal text-muted-foreground">
                      {` · ${t(`community.flairs.${flair}`)}`}
                    </RNText>
                  ) : null}
                </RNText>
                <Ionicons name="chevron-down" size={13} color={colors.grey} />
              </Pressable>
            </DropdownMenu.Trigger>
            <DropdownMenu.Content>
              {sorts.map((key: FeedSort) => (
                <DropdownMenu.CheckboxItem
                  key={key}
                  value={sort === key}
                  onValueChange={() => setSort(key)}>
                  <DropdownMenu.ItemTitle>{t(`community.sort.${key}`)}</DropdownMenu.ItemTitle>
                </DropdownMenu.CheckboxItem>
              ))}
              {subjectsScope ? (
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
              ) : null}
            </DropdownMenu.Content>
          </DropdownMenu.Root>
          {subjectsScope && flair ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('community.emptyFlair.clear')}
              hitSlop={10}
              onPress={() => pickFlair(undefined)}
              className="ml-auto active:opacity-50">
              <Ionicons name="close-circle" size={18} color={colors.grey} />
            </Pressable>
          ) : null}
        </View>

        {readOnlyCampus && !subjectsScope ? (
          <Text className="mt-3 px-1 text-[15px] leading-5 text-muted-foreground">
            {t('community.otherCampusNotice', {
              campus: CAMPUS_LABELS[viewingCampus!],
              home: CAMPUS_LABELS[homeCampus!],
            })}
          </Text>
        ) : null}
      </View>
    ),
    [
      activeSubjects,
      campusLabel,
      changeScope,
      colors.grey,
      flair,
      flairs,
      hasSubjects,
      homeCampus,
      pickFlair,
      readOnlyCampus,
      scope,
      setSort,
      sort,
      sorts,
      subjectsScope,
      t,
      viewingCampus,
    ]
  );

  const empty = sessionMissing ? (
    <CommunitySessionExpired />
  ) : isLoading ? (
    <PostFeedSkeleton />
  ) : flair ? (
    <View
      className="items-center rounded-2xl bg-card px-6 py-8"
      style={{ borderCurve: 'continuous' }}>
      <Text className="text-center text-[17px] font-medium">
        {t('community.emptyFlair.title', { flair: t(`community.flairs.${flair}`) })}
      </Text>
      <Text className="mt-1 text-center text-[15px] leading-5 text-muted-foreground">
        {subjectsScope
          ? t('community.emptyFlair.subtitleSubjects')
          : t('community.emptyFlair.subtitleCampus')}
      </Text>
      <View className="mt-5 flex-row gap-3">
        <Button variant="tonal" size="md" onPress={() => pickFlair(undefined)}>
          {t('community.emptyFlair.clear')}
        </Button>
        {canPost ? (
          <Button variant="primary" size="md" onPress={createPost}>
            {t('community.emptyFlair.create')}
          </Button>
        ) : null}
      </View>
    </View>
  ) : (
    <View className="rounded-2xl bg-card px-4 py-3.5" style={{ borderCurve: 'continuous' }}>
      <Text className="text-[17px]">
        {subjectsScope ? t('community.emptySubjects.title') : t('community.emptyTitle')}
      </Text>
      <Text className="mt-0.5 text-[15px] text-muted-foreground">
        {subjectsScope ? t('community.emptySubjects.subtitle') : t('community.emptySubtitle')}
      </Text>
    </View>
  );

  return (
    <TabScreen
      header={<CommunityTabHeader inSubjects={subjectsScope} canPost={canPost} flair={flair} />}>
      <FlatList
        {...LIST_PERF_PROPS}
        data={list}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ItemSeparatorComponent={PostSeparator}
        ListHeaderComponent={header}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="px-4 pt-2 pb-32"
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
    </TabScreen>
  );
};

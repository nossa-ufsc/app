import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text as RNText, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as DropdownMenu from 'zeego/dropdown-menu';
import { useConvexAuth, usePaginatedQuery, useQuery } from 'convex/react';
import { useTranslation } from 'react-i18next';

import { api } from '@/convex/_generated/api';
import { Text } from '@/ui/text';
import { SectionHeader } from '@/ui/section-header';
import { Group, GroupSeparator, Row } from '@/ui/grouped-list';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { LIST_PERF_PROPS, useAutoFillPagination } from '@/utils/pagination';
import { GroupedPostRow, type FeedPost } from '../components/post-card';
import { ClassDeadlines } from '../components/class-deadlines';
import { ClassmateRow } from '../components/classmate-row';
import { SUBJECT_FLAIRS } from '../utils/community';
import { RoomUnavailable } from '../components/room-unavailable';

type Sort = 'hot' | 'new';
type Flair = (typeof SUBJECT_FLAIRS)[number];
const SORTS: Sort[] = ['new', 'hot'];
const PAGE_SIZE = 15;
const CLASSMATES_PREVIEW = 3;

const keyExtractor = (post: FeedPost) => post._id;

/**
 * Comunidade de uma matéria. O topo é um resumo curto (próximas datas e alguns
 * colegas, cada um com sua própria query independente para não recarregar um quando
 * o outro muda); o resto da tela são os posts, que carregam sozinhos ao rolar.
 */
export const SubjectRoomScreen = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  // `id` local da matéria, ou o código dela (link vindo de push: `/room/INE5404`).
  const subject = useEnvironmentStore((state) =>
    state.subjects?.find((s) => s.id === id || s.code === id)
  );
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  const classroom = useQuery(
    api.classrooms.getClassroomSummary,
    subject && isAuthenticated
      ? { subjectCode: subject.code, previewLimit: CLASSMATES_PREVIEW }
      : 'skip'
  );
  const [sort, setSort] = useState<Sort>('new');
  const [flair, setFlair] = useState<Flair | undefined>(undefined);
  const [onlyMyClass, setOnlyMyClass] = useState(false);

  const posts = usePaginatedQuery(
    api.posts.listSubject,
    subject && isAuthenticated
      ? { subjectCode: subject.code, sort, onlyMyClass, flair, compact: true }
      : 'skip',
    { initialNumItems: PAGE_SIZE }
  );

  const list = isAuthenticated ? posts.results : [];
  const listLength = list.length;
  const isLoading = authLoading || (isAuthenticated && posts.status === 'LoadingFirstPage');

  useAutoFillPagination({
    status: isAuthenticated ? posts.status : 'Exhausted',
    loadMore: posts.loadMore,
    visibleCount: listLength,
    pageSize: PAGE_SIZE,
    resetKey: `${subject?.code ?? ''}:${sort}:${flair ?? ''}:${onlyMyClass}`,
  });

  const handleLoadMore = useCallback(() => {
    if (isAuthenticated && posts.status === 'CanLoadMore') posts.loadMore(PAGE_SIZE);
  }, [isAuthenticated, posts]);

  const renderItem = useCallback(
    ({ item, index }: { item: FeedPost; index: number }) => (
      <GroupedPostRow post={item} isFirst={index === 0} isLast={index === listLength - 1} />
    ),
    [listLength]
  );

  const write = useCallback(() => {
    if (!subject) return;
    Haptics.selectionAsync();
    router.push({ pathname: '/new-post', params: { scope: 'subject', subjectCode: subject.code } });
  }, [subject]);

  const openClassmates = useCallback(() => {
    if (!subject) return;
    router.push({ pathname: '/classmates/[id]', params: { id: subject.id } });
  }, [subject]);

  const classmates = classroom?.classmatesPreview ?? [];
  // classSize inclui a própria pessoa.
  const otherCount = Math.max(0, (classroom?.classSize ?? 1) - 1);
  // O código já está no título da barra; aqui vai turma e professor.
  const meta = subject
    ? [
        subject.classGroup ? t('common.classGroup', { group: subject.classGroup }) : null,
        subject.professors?.[0],
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  const filterSummary = [
    flair ? t(`community.flairs.${flair}`) : null,
    onlyMyClass ? t('subjectRoom.audienceClass') : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const header = useMemo(() => {
    if (!subject) return undefined;
    return (
      <View className="gap-8 pb-3">
        <View className="px-1">
          <Text className="text-[28px] font-semibold leading-[34px]">{subject.name}</Text>
          <Text className="mt-1 text-[15px] text-muted-foreground">{meta}</Text>
        </View>

        {classroom ? <ClassDeadlines subject={subject} /> : null}

        {classroom ? (
          <View>
            <SectionHeader
              className="px-1"
              title={t('subjectRoom.classTitle', { group: classroom.classGroup })}
              detail={otherCount > 0 ? t('subjectRoom.classSize', { count: otherCount }) : null}
            />
            <Group>
              {classmates.length === 0 ? (
                <Row
                  subtitle={
                    otherCount > 0 ? t('subjectRoom.noClassmates') : t('subjectRoom.firstInClass')
                  }
                />
              ) : null}
              {classmates.map((mate) => (
                <ClassmateRow key={mate._id} mate={mate} />
              ))}
              {classroom.hasMoreClassmates ? (
                <Row
                  title={t('subjectRoom.seeAllClassmatesLabel')}
                  tint
                  chevron
                  onPress={openClassmates}
                />
              ) : null}
            </Group>
          </View>
        ) : null}

        <View className="flex-row items-center px-1">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger>
              <Pressable
                accessibilityLabel={t('community.sortLabel')}
                hitSlop={10}
                className="flex-row items-center gap-1">
                <RNText className="text-[17px] font-semibold text-foreground">
                  {t(`community.sort.${sort}`)}
                  {filterSummary ? (
                    <RNText className="font-normal text-muted-foreground">
                      {` · ${filterSummary}`}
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
                <DropdownMenu.SubTrigger key="flair">
                  <DropdownMenu.ItemTitle>{t('community.filter')}</DropdownMenu.ItemTitle>
                </DropdownMenu.SubTrigger>
                <DropdownMenu.SubContent>
                  {[undefined, ...SUBJECT_FLAIRS].map((key) => (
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
              {classroom ? (
                <DropdownMenu.CheckboxItem
                  key="class"
                  value={onlyMyClass}
                  onValueChange={() => setOnlyMyClass((value) => !value)}>
                  <DropdownMenu.ItemTitle>{t('subjectRoom.audienceClass')}</DropdownMenu.ItemTitle>
                </DropdownMenu.CheckboxItem>
              ) : null}
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        </View>
      </View>
    );
  }, [
    classroom,
    classmates,
    colors.grey,
    filterSummary,
    flair,
    meta,
    onlyMyClass,
    openClassmates,
    otherCount,
    sort,
    subject,
    t,
  ]);

  if (!subject) return <RoomUnavailable />;

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen
        options={{
          // O nome completo fica no conteúdo; no topo só o código, que nunca corta.
          title: subject.code,
          headerRight: classroom
            ? () => (
                <Pressable accessibilityLabel={t('subjectRoom.write')} hitSlop={8} onPress={write}>
                  <Ionicons name="create-outline" size={23} color={colors.primary} />
                </Pressable>
              )
            : undefined,
        }}
      />
      <FlatList
        {...LIST_PERF_PROPS}
        data={list}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ItemSeparatorComponent={GroupSeparator}
        ListHeaderComponent={header}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="px-4 pb-32 pt-2"
        onEndReachedThreshold={0.5}
        onEndReached={handleLoadMore}
        ListEmptyComponent={
          isLoading ? (
            <View className="h-24 items-center justify-center">
              <ActivityIndicator color={colors.grey} />
            </View>
          ) : !isAuthenticated || classroom === null ? (
            <Text className="px-4 text-[13px] leading-[18px] text-muted-foreground">
              {t('subjectRoom.notEnrolled')}
            </Text>
          ) : (
            <View className="rounded-xl bg-card px-4 py-3">
              <Text className="text-[17px]">
                {flair || onlyMyClass
                  ? t('subjectRoom.emptyFiltered')
                  : t('subjectRoom.emptyTitle')}
              </Text>
              {flair || onlyMyClass ? null : (
                <Text className="mt-0.5 text-[15px] text-muted-foreground">
                  {t('subjectRoom.emptySubtitle')}
                </Text>
              )}
            </View>
          )
        }
        ListFooterComponent={
          posts.status === 'LoadingMore' ? (
            <View className="h-16 items-center justify-center">
              <ActivityIndicator color={colors.grey} />
            </View>
          ) : undefined
        }
      />
    </View>
  );
};

import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  SectionList,
  Text as RNText,
  View,
  type SectionListData,
} from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as DropdownMenu from 'zeego/dropdown-menu';
import { useConvexAuth, usePaginatedQuery } from 'convex/react';
import { useTranslation } from 'react-i18next';

import { api } from '@/convex/_generated/api';
import { Text } from '@/ui/text';
import { SectionHeader } from '@/ui/section-header';
import { SegmentedControl } from '@/ui/segmented-control';
import { Group, GroupSeparator, Row, groupedEdgeClass } from '@/ui/grouped-list';
import { useBrand } from '@/theme/brand';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { LIST_PERF_PROPS, useAutoFillPagination } from '@/utils/pagination';
import type { Subject } from '@/types';
import {
  DeadlineRow,
  startOfToday,
  useDeadlineActions,
  type Deadline,
} from '../components/class-deadlines';
import { RoomUnavailable } from '../components/room-unavailable';

type When = 'upcoming' | 'past';
type TypeFilter = 'all' | Deadline['type'];
type StatusFilter = 'all' | 'confirmed' | 'unconfirmed' | 'mine';

const TYPES: TypeFilter[] = ['all', 'exam', 'assignment', 'task'];
const STATUSES: StatusFilter[] = ['all', 'confirmed', 'unconfirmed', 'mine'];
const PAGE_SIZE = 20;

const monthKey = (date: string) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${d.getMonth()}`;
};

const monthLabel = (date: string) => {
  const d = new Date(date);
  const label = d.toLocaleDateString(getDateLocale(), {
    month: 'long',
    ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}),
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
};

type MonthSection = { key: string; label: string; data: Deadline[] };

/** Datas em sequência agrupadas por mês, na ordem em que chegaram. */
const groupByMonth = (deadlines: Deadline[]): MonthSection[] => {
  const groups: MonthSection[] = [];
  for (const deadline of deadlines) {
    const key = monthKey(deadline.date);
    const last = groups[groups.length - 1];
    if (last?.key === key) last.data.push(deadline);
    else groups.push({ key, label: monthLabel(deadline.date), data: [deadline] });
  }
  return groups;
};

const keyExtractor = (deadline: Deadline) => deadline._id;

/**
 * Todas as datas compartilhadas pela turma: próximas ou passadas, com filtro por
 * tipo e pela relação do leitor com a data (confirmei, falta confirmar, minhas).
 */
export const DeadlinesListScreen = () => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const subject = useEnvironmentStore((state) =>
    state.subjects?.find((s) => s.id === id || s.code === id)
  );
  return subject ? <DeadlinesList subject={subject} /> : <RoomUnavailable />;
};

const DeadlinesList = ({ subject }: { subject: Subject }) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const brandInk = brand.ink;
  const { colors } = useColorScheme();
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  const subjectCode = subject.code;
  // Fixo enquanto a tela está aberta, para os argumentos da query não mudarem a cada render.
  const [from] = useState(() => startOfToday().toISOString());
  const [when, setWhen] = useState<When>('upcoming');
  const [type, setType] = useState<TypeFilter>('all');
  const [status, setStatus] = useState<StatusFilter>('all');

  const deadlines = usePaginatedQuery(
    api.classrooms.listDeadlines,
    isAuthenticated
      ? { subjectCode, when, from, type: type === 'all' ? undefined : type, status }
      : 'skip',
    { initialNumItems: PAGE_SIZE }
  );
  const { isSaved, isVisible, resolveDeadline, openDeadline, swipeActions } =
    useDeadlineActions(subject);
  const filtered = type !== 'all' || status !== 'all';

  const visibleDeadlines = useMemo(
    () => deadlines.results.filter(isVisible).map(resolveDeadline),
    [deadlines.results, isVisible, resolveDeadline]
  );
  const sections = useMemo(() => groupByMonth(visibleDeadlines), [visibleDeadlines]);

  // Para filtros pós-página ("confirmed"/"unconfirmed"), preenche automaticamente se a 1ª página vier vazia/curta.
  useAutoFillPagination({
    status: isAuthenticated ? deadlines.status : 'Exhausted',
    loadMore: deadlines.loadMore,
    visibleCount: visibleDeadlines.length,
    pageSize: PAGE_SIZE,
    minItems: 8,
    resetKey: `${when}:${type}:${status}`,
  });

  const handleLoadMore = useCallback(() => {
    if (deadlines.status === 'CanLoadMore') deadlines.loadMore(PAGE_SIZE);
  }, [deadlines]);

  const filterSummary = [
    type !== 'all' ? t(`subjectActivities.typeFilter.${type}`) : null,
    status !== 'all' ? t(`subjectActivities.statusFilter.${status}`) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const firstSectionKey = sections[0]?.key;

  const renderSectionHeader = useCallback(
    ({ section }: { section: SectionListData<Deadline, MonthSection> }) => (
      <SectionHeader
        className="mt-6 px-1"
        title={section.label}
        detail={t('subjectActivities.dates', { count: section.data.length })}
      />
    ),
    [t]
  );

  const renderItem = useCallback(
    ({
      item,
      index,
      section,
    }: {
      item: Deadline;
      index: number;
      section: SectionListData<Deadline, MonthSection>;
    }) => (
      <View className={groupedEdgeClass(index === 0, index === section.data.length - 1)}>
        <DeadlineRow
          deadline={item}
          saved={isSaved(item)}
          onPress={() => openDeadline(item)}
          swipe={swipeActions(item)}
          hint={section.key === firstSectionKey && index === 0}
        />
      </View>
    ),
    [firstSectionKey, isSaved, openDeadline, swipeActions]
  );

  const header = useMemo(
    () => (
      <View className="gap-3">
        <SegmentedControl
          options={[
            { value: 'upcoming', label: t('subjectActivities.upcoming') },
            { value: 'past', label: t('subjectActivities.past') },
          ]}
          value={when}
          onChange={setWhen}
        />
        <View className="flex-row items-center justify-between px-1">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger>
              <Pressable
                accessibilityLabel={t('subjectActivities.filter')}
                hitSlop={10}
                className="flex-row items-center gap-1">
                <Ionicons
                  name={filtered ? 'filter-circle' : 'filter-circle-outline'}
                  size={20}
                  color={filtered ? brandInk : colors.grey}
                />
                <RNText
                  className="text-[15px]"
                  style={{ color: filtered ? brandInk : colors.grey }}>
                  {filtered ? filterSummary : t('subjectActivities.filter')}
                </RNText>
              </Pressable>
            </DropdownMenu.Trigger>
            <DropdownMenu.Content>
              <DropdownMenu.Group key="type">
                {TYPES.map((key) => (
                  <DropdownMenu.CheckboxItem
                    key={`type-${key}`}
                    value={type === key}
                    onValueChange={() => setType(key)}>
                    <DropdownMenu.ItemTitle>
                      {t(`subjectActivities.typeFilter.${key}`)}
                    </DropdownMenu.ItemTitle>
                  </DropdownMenu.CheckboxItem>
                ))}
              </DropdownMenu.Group>
              <DropdownMenu.Group key="status">
                {STATUSES.map((key) => (
                  <DropdownMenu.CheckboxItem
                    key={`status-${key}`}
                    value={status === key}
                    onValueChange={() => setStatus(key)}>
                    <DropdownMenu.ItemTitle>
                      {t(`subjectActivities.statusFilter.${key}`)}
                    </DropdownMenu.ItemTitle>
                  </DropdownMenu.CheckboxItem>
                ))}
              </DropdownMenu.Group>
            </DropdownMenu.Content>
          </DropdownMenu.Root>
          {filtered ? (
            <Pressable
              hitSlop={10}
              onPress={() => {
                setType('all');
                setStatus('all');
              }}
              className="active:opacity-60">
              <Text className="text-[15px]" style={{ color: brandInk }}>
                {t('subjectActivities.clearFilters')}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    ),
    [brandInk, colors.grey, filterSummary, filtered, status, t, type, when]
  );

  const isLoading =
    authLoading ||
    deadlines.status === 'LoadingFirstPage' ||
    (sections.length === 0 && deadlines.status === 'LoadingMore');

  return (
    <>
      <Stack.Screen
        options={{
          title: t('subjectActivities.listTitle'),
          headerRight: () => (
            <Pressable
              accessibilityLabel={t('subjectActivities.share')}
              hitSlop={8}
              onPress={() => router.push({ pathname: '/share-deadline', params: { subjectCode } })}>
              <Ionicons name="add" size={26} color={colors.primary} />
            </Pressable>
          ),
        }}
      />
      <SectionList
        {...LIST_PERF_PROPS}
        className="flex-1 bg-background"
        sections={sections}
        keyExtractor={keyExtractor}
        renderSectionHeader={renderSectionHeader}
        renderItem={renderItem}
        ItemSeparatorComponent={GroupSeparator}
        ListHeaderComponent={header}
        stickySectionHeadersEnabled={false}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="px-4 pb-32 pt-2"
        onEndReachedThreshold={0.5}
        onEndReached={handleLoadMore}
        ListEmptyComponent={
          !isAuthenticated && !authLoading ? (
            <View className="mt-6">
              <Group>
                <Row subtitle={t('subjectRoom.notEnrolled')} />
              </Group>
            </View>
          ) : isLoading ? (
            <View className="mt-6 h-24 items-center justify-center">
              <ActivityIndicator color={colors.grey} />
            </View>
          ) : (
            <View className="mt-6">
              <Group>
                <Row
                  subtitle={
                    filtered
                      ? t('subjectActivities.emptyFiltered')
                      : when === 'upcoming'
                        ? t('subjectActivities.noUpcoming')
                        : t('subjectActivities.emptyPast')
                  }
                />
              </Group>
            </View>
          )
        }
        ListFooterComponent={
          sections.length > 0 && deadlines.status === 'LoadingMore' ? (
            <View className="h-16 items-center justify-center">
              <ActivityIndicator color={colors.grey} />
            </View>
          ) : undefined
        }
      />
    </>
  );
};

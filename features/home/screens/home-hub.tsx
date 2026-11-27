import { type ComponentRef, memo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text as RNText, View } from 'react-native';
import { Image } from '@/ui/image';
import Animated, { Easing, FadeIn, FadeInUp } from 'react-native-reanimated';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as DropdownMenu from 'zeego/dropdown-menu';
import { useQuery } from 'convex/react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { UserAvatar } from '@/features/profile/components/user-avatar';

import { api } from '@/convex/_generated/api';
import { Text } from '@/ui/text';
import { useBrand } from '@/theme/brand';
import { isConvexConfigured } from '@/utils/convex';
import { useColorScheme } from '@/utils/use-color-scheme';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { cn } from '@/utils/cn';
import { CAMPUS_LABELS } from '@/features/settings/utils/const';
import { useEventsPreview } from '@/features/events/hooks/use-events';
import { EVENT_CATEGORY_ORDER } from '@/features/events/utils/event-category-meta';
import { eventImageSource } from '@/features/events/utils/event-image';
import { formatEventCardWhen, type EventCardWhen } from '@/features/events/utils/format-date-time';
import { timeAgo } from '@/features/community/utils/community';
import type { FeedPost } from '@/features/community/components/post-card';
import type { Event, EventCategoryFilter } from '@/types';
import { ClassList, useClassList } from '../components/class-list';
import { SectionHeader } from '@/ui/section-header';
import { SkeletonBlock as Bar, SkeletonPulse } from '@/ui/skeleton';
import { HomeScroll, ProfileButton, haptic, openMenu } from '../components/home-ui';
import { capitalize, noOrphan, tabular, useNow, useRuToday } from '../hooks/use-home-today';

// Uma curva e uma duração para tudo que entra; seções com 50 ms de defasagem.
const EASE = Easing.bezier(0.22, 1, 0.36, 1);
const enter = (index: number) =>
  FadeInUp.duration(420)
    .delay(index * 50)
    .easing(EASE)
    .withInitialValues({ opacity: 0, transform: [{ translateY: 8 }] });

// Conteúdo que chega depois do esqueleto entra num fade curto, sem deslocar.
const reveal = FadeIn.duration(260).easing(EASE);

const COVER = 232;
const GAP = 12;

/**
 * Home. Estrutura: cabeçalho → aulas → RU → eventos →
 * comunidade. A cor vive em dois lugares só: as capas dos eventos (o momento
 * rico da tela) e a linha azul da aula em foco; o resto é neutro.
 */
export const HomeHub = () => {
  const now = useNow();
  const campus = useEnvironmentStore((s) => s.campus);
  const weekday = capitalize(now.toLocaleDateString(getDateLocale(), { weekday: 'long' }));
  const subtitle = [
    now.toLocaleDateString(getDateLocale(), { day: 'numeric', month: 'long' }),
    campus ? CAMPUS_LABELS[campus] : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <HomeScroll>
      <Animated.View
        entering={enter(0)}
        className="flex-row items-center justify-between gap-4 px-5 pt-2">
        <View className="flex-1">
          <Text
            className="text-[34px] leading-[40px] font-semibold"
            style={{ letterSpacing: -0.6 }}>
            {weekday}
          </Text>
          <Text className="mt-0.5 text-[17px] leading-[22px] text-muted-foreground">
            {subtitle}
          </Text>
        </View>
        <ProfileButton size={36} />
      </Animated.View>

      <View className="mt-8 gap-10">
        <Animated.View entering={enter(1)}>
          <Classes now={now} />
        </Animated.View>
        <Animated.View entering={enter(2)}>
          <RuFeature now={now} />
        </Animated.View>
        <Animated.View entering={enter(3)}>
          <EventCarousel />
        </Animated.View>
        <Animated.View entering={enter(4)}>
          <Trending />
        </Animated.View>
      </View>
    </HomeScroll>
  );
};

const Classes = ({ now }: { now: Date }) => {
  const { t } = useTranslation();
  const { classes, nextDayLabel } = useClassList(now);
  const range =
    classes.length > 0
      ? `${classes[0].time.startTime}–${classes[classes.length - 1].time.endTime}`
      : null;

  return (
    <View className="px-5">
      <SectionHeader title={nextDayLabel ?? t('homeHub.classes')} detail={range} />
      {classes.length > 0 ? (
        <ClassList now={now} />
      ) : (
        <Text className="text-[15px] text-muted-foreground">{t('homeHub.noClassesToday')}</Text>
      )}
    </View>
  );
};

const RuFeature = ({ now }: { now: Date }) => {
  const { t } = useTranslation();
  const ru = useRuToday(now);
  const meal = t(`menu.meals.${ru.meal}`).toLowerCase();
  const detail = ru.tomorrow ? `${t('homeHub.tomorrow').toLowerCase()}, ${meal}` : meal;
  const lower = (v: string) => v.charAt(0).toLowerCase() + v.slice(1);
  return (
    <Pressable onPress={openMenu} className="px-5 active:opacity-70">
      <SectionHeader
        title={ru.title}
        detail={detail}
        action={t('homeHub.weekMenu')}
        onAction={openMenu}
      />
      {ru.status === 'loading' ? (
        <RuSkeleton />
      ) : ru.status === 'dishes' && ru.main ? (
        <Animated.View entering={reveal}>
          <Text
            className="text-[28px] leading-[34px] font-semibold"
            style={{ letterSpacing: -0.4 }}>
            {noOrphan(ru.main)}
          </Text>
          {ru.side ? (
            <Text className="mt-1 text-[17px] leading-[22px] text-muted-foreground">
              {t('homeHub.withSide', { side: lower(ru.side) })}
            </Text>
          ) : null}
          {ru.vegetarian ? (
            <View className="mt-4 border-t border-border pt-3">
              <Text className="text-[13px] leading-4 text-muted-foreground">
                {t('homeHub.vegetarianOption')}
              </Text>
              <Text className="mt-1 text-[15px] leading-5 font-medium">{ru.vegetarian}</Text>
            </View>
          ) : null}
        </Animated.View>
      ) : (
        <Text className="text-[15px] text-muted-foreground">
          {ru.status === 'image'
            ? t('homeHub.imageMenu')
            : ru.status === 'closed'
              ? t('menu.closedTitle')
              : ru.status === 'error'
                ? t('menu.loadError')
                : t('homeHub.noMenu')}
        </Text>
      )}
    </Pressable>
  );
};

/** Mesmo desenho do prato do dia: título grande em duas linhas, guarnição e vegetariano. */
const RuSkeleton = () => (
  <SkeletonPulse>
    <Bar width="78%" height={26} radius={7} className="mt-1" />
    <Bar width="46%" height={26} radius={7} className="mt-2" />
    <Bar width="52%" height={15} className="mt-3" />
    <View className="mt-5 border-t border-border pt-3">
      <Bar width={120} height={11} />
      <Bar width="60%" height={14} className="mt-2" />
    </View>
  </SkeletonPulse>
);

const EventCarousel = memo(() => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const category = useEnvironmentStore((s) => s.homeEventCategory) ?? 'all';
  const setHomeEventCategory = useEnvironmentStore((s) => s.setHomeEventCategory);
  const { data, isLoading, categories, categoriesLoaded } = useEventsPreview(8, category);
  const events = data ?? [];

  if (
    !isLoading &&
    events.length === 0 &&
    (category === 'all' || (categoriesLoaded && categories.length === 0))
  ) {
    return null;
  }

  const menuCategories = categoriesLoaded
    ? EVENT_CATEGORY_ORDER.filter((c) => categories.includes(c) || c === category)
    : EVENT_CATEGORY_ORDER;
  const selectedLabel =
    category === 'all' ? t('events.filterAll') : t(`events.categoryFilters.${category}`);

  const handleSelectCategory = (next: EventCategoryFilter) => {
    if (next === category) return;
    haptic();
    setHomeEventCategory(next);
    scrollRef.current?.scrollTo({ x: 0, animated: false });
  };

  return (
    <View>
      <View className="mb-3 flex-row items-center justify-between gap-3 px-5">
        <View className="flex-1 flex-row items-center">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger>
              <Pressable
                onPressIn={() => haptic()}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={t('homeHub.filterEvents')}
                accessibilityValue={{ text: selectedLabel }}
                className="flex-row items-center gap-1 active:opacity-60">
                <RNText
                  className="shrink text-[17px] leading-[22px] font-semibold text-foreground"
                  numberOfLines={1}>
                  {t('homeHub.onCampus')}
                  <RNText className="font-normal text-muted-foreground">
                    {`  ${selectedLabel.toLowerCase()}`}
                  </RNText>
                </RNText>
                <Ionicons name="chevron-down" size={14} color={colors.grey} />
              </Pressable>
            </DropdownMenu.Trigger>
            <DropdownMenu.Content>
              <DropdownMenu.Label>{t('homeHub.filterEvents')}</DropdownMenu.Label>
              <DropdownMenu.CheckboxItem
                key="all"
                value={category === 'all'}
                onValueChange={() => handleSelectCategory('all')}>
                <DropdownMenu.ItemIndicator />
                <DropdownMenu.ItemTitle>{t('events.filterAll')}</DropdownMenu.ItemTitle>
              </DropdownMenu.CheckboxItem>
              {menuCategories.map((c) => (
                <DropdownMenu.CheckboxItem
                  key={c}
                  value={category === c}
                  onValueChange={() => handleSelectCategory(c)}>
                  <DropdownMenu.ItemIndicator />
                  <DropdownMenu.ItemTitle>
                    {t(`events.categoryFilters.${c}`)}
                  </DropdownMenu.ItemTitle>
                </DropdownMenu.CheckboxItem>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        </View>
        <Pressable
          hitSlop={12}
          onPress={() => {
            haptic();
            router.push('/(app)/(tabs)/(events)/events');
          }}
          className="active:opacity-60">
          <Text className="text-[15px] leading-[22px]" style={{ color: brand.ink }}>
            {t('homeHub.seeAll')}
          </Text>
        </Pressable>
      </View>

      {!isLoading && events.length === 0 ? (
        <Text className="px-5 text-[15px] text-muted-foreground">
          {t('homeHub.noEventsInCategory')}
        </Text>
      ) : (
        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          decelerationRate="fast"
          snapToInterval={COVER + GAP}
          scrollEnabled={!isLoading}
          contentContainerStyle={{ gap: GAP, paddingHorizontal: 20 }}>
          {isLoading ? (
            <SkeletonPulse className="flex-row" style={{ gap: GAP }}>
              <EventCoverSkeleton />
              <EventCoverSkeleton />
            </SkeletonPulse>
          ) : (
            events.map((event) => (
              <Animated.View key={event.id} entering={reveal}>
                <EventCover event={event} />
              </Animated.View>
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
});

const EventCoverSkeleton = () => (
  <View style={{ width: COVER }}>
    <Bar width={COVER} height={COVER} radius={16} />
    <Bar width={96} height={11} className="mt-3.5" />
    <Bar width="88%" height={15} className="mt-2" />
    <Bar width="55%" height={11} className="mt-2" />
  </View>
);

/** "Hoje · 20:00", "Sáb, 12 set · Dia inteiro" (mesmo texto do card de eventos). */
const formatCoverWhen = (when: EventCardWhen, t: TFunction) => {
  if (when.kind === 'ongoing') {
    return `${t('events.ongoing')} · ${t('events.until', { date: when.until })}`;
  }
  const first = when.relative ? t(`events.${when.relative}`) : when.date;
  const second =
    when.time ?? (when.endDate ? t('events.until', { date: when.endDate }) : t('events.allDay'));
  return `${first} · ${second}`;
};

const EventCover = ({ event }: { event: Event }) => {
  const { t } = useTranslation();
  const { isDarkColorScheme } = useColorScheme();
  const [failed, setFailed] = useState(false);
  // Dia inteiro sai no fuso de Brasília; com hora, no do aparelho.
  const when = formatCoverWhen(formatEventCardWhen(event, Date.now()), t);

  return (
    <Pressable
      onPress={() => {
        haptic();
        router.push({ pathname: '/event/[id]', params: { id: event.id } });
      }}
      style={{ width: COVER }}
      className="active:opacity-80">
      <Image
        source={eventImageSource(failed ? null : event.image_url)}
        onError={() => setFailed(true)}
        className="rounded-2xl bg-foreground/5"
        style={{
          width: COVER,
          height: COVER,
          borderCurve: 'continuous',
          borderWidth: 0.5,
          borderColor: isDarkColorScheme ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)',
        }}
        contentFit="cover"
        recyclingKey={event.image_url || undefined}
      />
      <Text className="mt-3 text-[13px] leading-4 text-muted-foreground" style={tabular}>
        {when}
      </Text>
      <Text className="mt-1 text-[16px] leading-[21px] font-semibold" numberOfLines={2}>
        {event.name}
      </Text>
      {event.location ? (
        <Text className="mt-0.5 text-[13px] leading-4 text-muted-foreground" numberOfLines={1}>
          {event.location}
        </Text>
      ) : null}
    </Pressable>
  );
};

const Trending = memo(() => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const campus = useEnvironmentStore((s) => s.campus);
  const posts = useQuery(
    api.posts.listTopWeek,
    isConvexConfigured ? { limit: 3, compact: true, campus: campus ?? undefined } : 'skip'
  ) as FeedPost[] | undefined;
  const isLoading = isConvexConfigured && posts === undefined;
  const top = (posts ?? []).slice(0, 3);
  if (!isLoading && top.length === 0) return null;

  return (
    <View className="px-5">
      <SectionHeader
        title={t('homeHub.community')}
        detail={t('homeHub.trendingShort')}
        action={t('homeHub.seeAll')}
        onAction={() => router.push('/(app)/(tabs)/(community)/community')}
      />
      <View className="overflow-hidden rounded-2xl bg-card" style={{ borderCurve: 'continuous' }}>
        {isLoading ? <TrendingSkeleton /> : null}
        {top.map((post, idx) => (
          <AnimatedPressable
            key={post._id}
            entering={reveal}
            onPress={() => {
              haptic();
              router.push({ pathname: '/post/[id]', params: { id: post._id } });
            }}
            className={cn('px-4 py-3 active:bg-foreground/5', idx > 0 && 'border-t border-border')}>
            <Text className="text-[13px] leading-4 text-muted-foreground">
              {[post.subjectCode, t(`community.flairs.${post.flair}`), timeAgo(t, post.createdAt)]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            <Text className="mt-1 text-[16px] leading-[21px] font-semibold" numberOfLines={2}>
              {post.title}
            </Text>
            <View className="mt-2 flex-row items-center gap-4">
              <View className="flex-row items-center gap-1">
                <Ionicons name="arrow-up" size={14} color={colors.grey} />
                <Text className="text-[13px] leading-4 text-muted-foreground" style={tabular}>
                  {post.upvotesCount}
                </Text>
              </View>
              <View className="flex-row items-center gap-1">
                <Ionicons name="chatbubble-outline" size={13} color={colors.grey} />
                <Text className="text-[13px] leading-4 text-muted-foreground" style={tabular}>
                  {post.commentsCount}
                </Text>
              </View>
              {post.author ? (
                <View className="flex-1 flex-row items-center justify-end gap-1.5">
                  <UserAvatar
                    name={post.author.displayName}
                    avatarUrl={post.author.avatarUrl}
                    size={20}
                  />
                  <Text className="shrink text-[13px] text-muted-foreground" numberOfLines={1}>
                    {post.author.displayName}
                  </Text>
                </View>
              ) : null}
            </View>
          </AnimatedPressable>
        ))}
      </View>
    </View>
  );
});

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Três linhas no cartão, cada uma com meta, título e contadores. */
const TrendingSkeleton = () => (
  <SkeletonPulse>
    {[0.82, 0.64, 0.74].map((title, idx) => (
      <View key={idx} className={cn('px-4 py-3', idx > 0 && 'border-t border-border')}>
        <Bar width={130} height={11} className="mt-0.5" />
        <Bar width={`${title * 100}%`} height={15} className="mt-2" />
        <View className="mt-2.5 flex-row gap-4">
          <Bar width={26} height={11} />
          <Bar width={26} height={11} />
        </View>
      </View>
    ))}
  </SkeletonPulse>
);

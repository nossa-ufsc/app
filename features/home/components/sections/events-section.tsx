import { memo, useState } from 'react';
import { Pressable, ScrollView, Text as RNText, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import * as DropdownMenu from 'zeego/dropdown-menu';

import { useEventsPreview } from '@/features/events/hooks/use-events';
import { EVENT_CATEGORY_ORDER } from '@/features/events/utils/event-category-meta';
import { eventImageSource } from '@/features/events/utils/event-image';
import {
  formatEventCardWhen,
  formatEventListWhen,
  type EventCardWhen,
} from '@/features/events/utils/format-date-time';
import { useBrand } from '@/theme/brand';
import type { Event, EventCategoryFilter, HomeLayouts } from '@/types';
import { Image } from '@/ui/image';
import { SkeletonBlock as Bar, SkeletonPulse } from '@/ui/skeleton';
import { openTab } from '@/features/tab-bar/utils/open-tab';
import { Text } from '@/ui/text';
import { cn } from '@/utils/cn';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { capitalize, tabular } from '../../hooks/use-home-today';
import { haptic } from '../home-ui';
import { reveal } from './motion';
import { useLargeText } from './use-large-text';

const GAP = 12;
const LIST_COUNT = 4;

type CoverSize = 'large' | 'small';
const COVER: Record<CoverSize, number> = { large: 232, small: 132 };

const openEvent = (event: Event) => {
  haptic();
  router.push({ pathname: '/event/[id]', params: { id: event.id } });
};

export const EventsSection = memo(({ layout }: { layout: HomeLayouts['events'] }) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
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
  };

  return (
    <View className="mb-10">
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
            openTab('events');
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
        // A chave volta o carrossel ao começo quando o filtro muda.
        <EventPreviews key={category} events={events} isLoading={isLoading} layout={layout} />
      )}
    </View>
  );
});

export const EventPreviews = ({
  events,
  isLoading,
  layout,
}: {
  events: Event[];
  isLoading: boolean;
  layout: HomeLayouts['events'];
}) => {
  const largeText = useLargeText();
  if (layout === 'list') {
    return <EventList events={events.slice(0, LIST_COUNT)} isLoading={isLoading} />;
  }
  // Na capa pequena, letra grande parte as palavras no meio.
  const size = largeText ? 'large' : layout;
  return <EventCarousel key={size} events={events} isLoading={isLoading} size={size} />;
};

const EventCarousel = ({
  events,
  isLoading,
  size,
}: {
  events: Event[];
  isLoading: boolean;
  size: CoverSize;
}) => (
  <ScrollView
    horizontal
    showsHorizontalScrollIndicator={false}
    decelerationRate="fast"
    snapToInterval={COVER[size] + GAP}
    scrollEnabled={!isLoading}
    contentContainerStyle={{ gap: GAP, paddingHorizontal: 20 }}>
    {isLoading ? (
      <SkeletonPulse className="flex-row" style={{ gap: GAP }}>
        {(size === 'large' ? [0, 1] : [0, 1, 2]).map((index) => (
          <EventCoverSkeleton key={index} size={size} />
        ))}
      </SkeletonPulse>
    ) : (
      events.map((event) => (
        <Animated.View key={event.id} entering={reveal}>
          <EventCover event={event} size={size} />
        </Animated.View>
      ))
    )}
  </ScrollView>
);

const EventCoverSkeleton = ({ size }: { size: CoverSize }) => (
  <View style={{ width: COVER[size] }}>
    <Bar width={COVER[size]} height={COVER[size]} radius={size === 'large' ? 16 : 12} />
    {size === 'large' ? (
      <>
        <Bar width={96} height={11} className="mt-3.5" />
        <Bar width="88%" height={15} className="mt-2" />
        <Bar width="55%" height={11} className="mt-2" />
      </>
    ) : (
      <>
        <Bar width={80} height={10} className="mt-[11px]" />
        <Bar width="90%" height={13} className="mt-2" />
      </>
    )}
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

/** Na capa menor só cabe o essencial: "Até Sex, 18 dez", "Qui, 17 dez · 14:00", "Sáb, 19 dez". */
const formatSmallCoverWhen = (when: EventCardWhen, t: TFunction) => {
  if (when.kind === 'ongoing') return capitalize(t('events.until', { date: when.until }));
  const first = when.relative ? t(`events.${when.relative}`) : when.date;
  return when.time ? `${first} · ${when.time}` : first;
};

const EventCover = ({ event, size }: { event: Event; size: CoverSize }) => {
  const { t } = useTranslation();
  const { isDarkColorScheme } = useColorScheme();
  const [failed, setFailed] = useState(false);
  const large = size === 'large';
  // Dia inteiro sai no fuso de Brasília; com hora, no do aparelho.
  const when = formatEventCardWhen(event, Date.now());

  return (
    <Pressable
      onPress={() => openEvent(event)}
      style={{ width: COVER[size] }}
      className="active:opacity-80">
      <Image
        source={eventImageSource(failed ? null : event.image_url)}
        onError={() => setFailed(true)}
        className="bg-foreground/5"
        style={{
          width: COVER[size],
          height: COVER[size],
          borderRadius: large ? 16 : 12,
          borderCurve: 'continuous',
          borderWidth: 0.5,
          borderColor: isDarkColorScheme ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)',
        }}
        contentFit="cover"
        recyclingKey={event.image_url || undefined}
      />
      <Text
        className={cn(
          'leading-4 text-muted-foreground',
          large ? 'mt-3 text-[13px]' : 'mt-2 text-[12px]'
        )}
        style={tabular}
        numberOfLines={large ? undefined : 1}>
        {large ? formatCoverWhen(when, t) : formatSmallCoverWhen(when, t)}
      </Text>
      <Text
        className={cn(
          'font-semibold',
          large ? 'mt-1 text-[16px] leading-[21px]' : 'mt-0.5 text-[14px] leading-[18px]'
        )}
        numberOfLines={2}>
        {event.name}
      </Text>
      {large && event.location ? (
        <Text className="mt-0.5 text-[13px] leading-4 text-muted-foreground" numberOfLines={1}>
          {event.location}
        </Text>
      ) : null}
    </Pressable>
  );
};

/** Data numa coluna e o evento ao lado, sem capa. */
const EventList = ({ events, isLoading }: { events: Event[]; isLoading: boolean }) => {
  if (isLoading) {
    return (
      <SkeletonPulse className="gap-4 px-5">
        {[0.8, 0.58, 0.7, 0.64].map((width, index) => (
          <View key={index} className="flex-row">
            <View className="w-[22%] min-w-21">
              <Bar width={46} height={14} className="mt-1" />
              <Bar width={26} height={11} className="mt-2" />
            </View>
            <View className="flex-1">
              <Bar width={`${width * 100}%`} height={15} className="mt-0.5" />
              <Bar width="46%" height={11} className="mt-2" />
            </View>
          </View>
        ))}
      </SkeletonPulse>
    );
  }
  return (
    <View className="gap-4 px-5">
      {events.map((event) => (
        <Animated.View key={event.id} entering={reveal}>
          <EventListRow event={event} />
        </Animated.View>
      ))}
    </View>
  );
};

const EventListRow = ({ event }: { event: Event }) => {
  const { t } = useTranslation();
  const stacked = useLargeText();
  const when = formatEventListWhen(event, Date.now());
  const until = when.until ? t('events.until', { date: when.until }) : null;
  const first = when.ongoing
    ? t('homeHub.now')
    : when.relative
      ? t(`events.${when.relative}`)
      : when.date;
  const details = [
    when.ongoing ? null : (when.time ?? until ?? t('events.allDay')),
    event.location,
  ].filter(Boolean);

  return (
    <Pressable
      onPress={() => openEvent(event)}
      className={cn('active:opacity-60', !stacked && 'flex-row')}>
      <View className={stacked ? 'flex-row items-baseline gap-2' : 'w-[22%] min-w-21 pr-2'}>
        <Text className="text-[15px] leading-[21px] font-medium" style={tabular} numberOfLines={1}>
          {first}
        </Text>
        <Text
          className="mt-0.5 text-[13px] leading-4 text-muted-foreground"
          style={tabular}
          numberOfLines={1}>
          {when.ongoing ? until : when.weekday}
        </Text>
      </View>
      <View className={stacked ? undefined : 'flex-1'}>
        <Text className="text-[16px] leading-[21px] font-medium" numberOfLines={stacked ? 2 : 1}>
          {event.name}
        </Text>
        {details.length > 0 ? (
          <Text
            className="mt-0.5 text-[13px] leading-4 text-muted-foreground"
            style={tabular}
            numberOfLines={1}>
            {details.join(' · ')}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
};

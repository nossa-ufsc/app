import { Alert, Platform, Pressable, ScrollView, View } from 'react-native';
import { Image } from '@/ui/image';
import { useEffect, useState } from 'react';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { Text } from '@/ui/text';
import { ImageViewer } from '@/ui/image-viewer';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { SkeletonBlock as Bar, SkeletonPulse } from '@/ui/skeleton';
import { Group, Row } from '@/ui/grouped-list';
import { SectionHeader } from '@/ui/section-header';
import { useBrand } from '@/theme/brand';
import { cn } from '@/utils/cn';
import { useColorScheme } from '@/utils/use-color-scheme';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { useEvent } from '../hooks/use-event';
import { useCheersTickets } from '../hooks/use-cheers-tickets';
import { formatEventDetailsDate } from '../utils/format-date-time';
import { getEventCategory, isOfficialEvent } from '../utils/event-category-meta';
import { isOngoing } from '../utils/event-list';
import { eventImageSource } from '../utils/event-image';
import { EventDescription } from '../components/event-description';
import { EventTickets } from '../components/event-tickets';
import { CAMPUS_LABELS } from '@/features/settings/utils/const';
import { useCalendar } from '@/features/calendar/hooks/use-calendar';
import { useCalendarColors } from '@/features/calendar/hooks/use-calendar-colors';
import { getSavedEventDefaultColor } from '@/features/calendar/utils/calendar-colors';
import { openExternalUrl } from '@/utils/open-external-url';
import {
  ColorSwatchPicker,
  useColorName,
} from '@/features/calendar/components/color-swatch-picker';
import { animateNextLayout } from '@/utils/reduce-motion';

const CTA_HEIGHT = 48;
const MAX_TAGS = 10;
const TOAST_VISIBLE_MS = 1500;

const ROUND_BUTTON_CLASS =
  'absolute h-9 w-9 items-center justify-center rounded-full bg-black/45 active:opacity-70';

const useTopButtonOffset = () => {
  const { top } = useSafeAreaInsets();
  // No page sheet do iOS o modal já começa abaixo da status bar; no Android não.
  return Platform.OS === 'ios' ? 12 : top + 12;
};

const CloseButton = () => {
  const offset = useTopButtonOffset();
  return (
    <Pressable
      onPress={() => router.back()}
      hitSlop={10}
      accessibilityRole="button"
      className={cn(ROUND_BUTTON_CLASS, 'left-4')}
      style={{ top: offset }}>
      <Ionicons name="close" size={22} color="white" />
    </Pressable>
  );
};

/** Espelho do CloseButton: liga/desliga o evento no calendário do app. */
const SaveButton = ({ saved, onPress }: { saved: boolean; onPress: () => void }) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const offset = useTopButtonOffset();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={t(saved ? 'events.removeFromCalendar' : 'events.addToCalendar')}
      className={cn(ROUND_BUTTON_CLASS, 'right-4')}
      style={[{ top: offset }, saved && { backgroundColor: brand.fill }]}>
      <Ionicons name={saved ? 'calendar' : 'calendar-outline'} size={20} color="white" />
    </Pressable>
  );
};

/** Confirmação discreta abaixo do botão; some sozinha. Remontada a cada toque (key). */
const SaveToast = ({ label }: { label: string }) => {
  const offset = useTopButtonOffset();
  const opacity = useSharedValue(0);

  useEffect(() => {
    opacity.value = withTiming(1, { duration: 150 });
    const timer = setTimeout(() => {
      opacity.value = withTiming(0, { duration: 250 });
    }, TOAST_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [opacity]);

  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Animated.View
      pointerEvents="none"
      className="absolute right-4 rounded-full bg-black/70 px-3 py-1.5"
      style={[animatedStyle, { top: offset + 44 }]}>
      <Text variant="caption1" className="text-white">
        {label}
      </Text>
    </Animated.View>
  );
};

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const hostnameOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/** "https://instagram.com/patolokoufsc" → "@patolokoufsc" */
const instagramHandle = (url: string) => {
  try {
    const handle = new URL(url).pathname.replace(/^\/+|\/+$/g, '');
    return handle ? `@${handle}` : url;
  } catch {
    return url;
  }
};

export const EventDetails = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  const { bottom } = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: event, isLoading } = useEvent(id);
  const { data: tickets } = useCheersTickets(event?.ticket_url);
  const [imageOpen, setImageOpen] = useState(false);
  const [toast, setToast] = useState<{ id: number; label: string } | null>(null);
  const { saveEvent, unsaveEvent, isEventSaved, getSavedEvent, setSavedEventColor } = useCalendar();
  const palette = useCalendarColors();
  const colorName = useColorName();
  const [colorOpen, setColorOpen] = useState(false);

  const saved = !!event && isEventSaved(event.id);
  const savedRecord = event ? getSavedEvent(event.id) : undefined;

  const toggleSaved = async () => {
    if (!event) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      if (saved) {
        await unsaveEvent(event.id);
        setToast({ id: Date.now(), label: t('events.removedFromCalendar') });
      } else {
        const result = await saveEvent(event);
        setToast({
          id: Date.now(),
          label: result?.reminderFailed
            ? t('calendarItemSheet.reminderFailed')
            : t('events.addedToCalendar'),
        });
      }
    } catch (error) {
      console.warn('Falha ao salvar evento no calendário:', error);
      setToast({ id: Date.now(), label: t('common.actionFailed') });
    }
  };

  const openExternal = async (url: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (!(await openExternalUrl(url))) {
      Alert.alert(t('common.error'), t('events.openLinkFailed'));
    }
  };

  const screenOptions = { headerShown: false } as const;

  if (isLoading && !event) {
    return (
      <View className="flex-1 bg-background">
        <Stack.Screen options={screenOptions} />
        <EventDetailsSkeleton />
        <CloseButton />
      </View>
    );
  }

  if (!event) {
    return (
      <View className="flex-1 bg-background">
        <Stack.Screen options={screenOptions} />
        <EmptyState title={t('events.notFound')} subtitle={t('events.notFoundSubtitle')}>
          <Button variant="tonal" className="mt-5" onPress={() => router.back()}>
            {t('common.close')}
          </Button>
        </EmptyState>
      </View>
    );
  }

  const official = isOfficialEvent(event);
  const category = getEventCategory(event);
  const categoryLabel = t(`events.categories.${category}`);
  const ongoing = isOngoing(event, Date.now());
  const date = formatEventDetailsDate(event.start_date, event.end_date, {
    allDay: !!event.is_all_day,
  });
  const hasTickets = !!event.ticket_url;
  const ctaLabel = official ? t('events.registration') : t('events.tickets');
  const ageRatingLabel = event.age_rating ? t(`events.ageRating.${event.age_rating}`) : null;
  const meta = [
    categoryLabel,
    event.is_free === true ? t('events.free') : event.is_free === false ? t('events.paid') : null,
    ageRatingLabel,
  ]
    .filter(Boolean)
    .join(' · ');
  const bottomBarHeight = hasTickets
    ? CTA_HEIGHT + 12 + Math.max(bottom, 12)
    : Math.max(bottom, 16);
  const description = event.description?.trim();
  // Tags vêm em pt-BR cru da fonte; compara com o id da categoria e com o rótulo pt-BR
  // (não com o rótulo traduzido, senão em en/es o badge "Talk" vem junto do chip "palestra").
  const categoryAliases = new Set(
    [category, t(`events.categories.${category}`, { lng: 'pt-BR' }), categoryLabel].map((s) =>
      s.toLowerCase()
    )
  );
  const tags = (event.tags ?? [])
    .filter((tag, i, all) => all.indexOf(tag) === i && !categoryAliases.has(tag.toLowerCase()))
    .slice(0, MAX_TAGS);
  const updatedAt = official && event.updated_at ? new Date(event.updated_at) : null;
  const updatedLabel =
    updatedAt && !isNaN(updatedAt.getTime())
      ? updatedAt.toLocaleString(getDateLocale(), {
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        })
      : null;

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen options={screenOptions} />

      <ScrollView
        contentContainerStyle={{ paddingBottom: bottomBarHeight + 32 }}
        showsVerticalScrollIndicator={false}>
        <Pressable
          onPress={() => setImageOpen(true)}
          accessibilityRole="imagebutton"
          accessibilityLabel={event.name}
          className="active:opacity-90">
          <Image
            source={eventImageSource(event.image_url)}
            className="w-full bg-muted"
            style={{ aspectRatio: 16 / 10 }}
            contentFit="cover"
          />
          {/* Dica de que a imagem abre em tela cheia. */}
          <View
            pointerEvents="none"
            className="absolute bottom-3 right-3 h-8 w-8 items-center justify-center rounded-full bg-black/45">
            <Ionicons name="expand-outline" size={16} color="white" />
          </View>
        </Pressable>
        <ImageViewer
          source={eventImageSource(event.image_url)}
          visible={imageOpen}
          onClose={() => setImageOpen(false)}
          accessibilityLabel={event.name}
        />

        <View className="px-4 pt-5">
          <View className="px-1">
            <Text className="text-[28px] font-semibold leading-[34px]">{event.name}</Text>
            <Text className="mt-1 text-[15px] leading-5 text-muted-foreground">
              {ongoing ? (
                <Text className="text-[15px] leading-5 text-amber-600 dark:text-amber-400">
                  {`${t('events.ongoing')} · `}
                </Text>
              ) : null}
              {meta}
            </Text>
            {event.source === 'user' && !!event.created_by?.name && (
              <Text className="text-[15px] leading-5 text-muted-foreground">
                {t('events.sentBy', { name: event.created_by.name })}
              </Text>
            )}
          </View>

          <View className="mt-6 gap-8">
            <Group
              footer={updatedLabel ? t('events.updatedAt', { date: updatedLabel }) : undefined}>
              <Row title={date.weekdayDate} subtitle={date.time ?? t('events.allDay')} />
              <Row title={event.location} subtitle={CAMPUS_LABELS[event.campus]} />
              {!!event.info_url && (
                <Row
                  title={t('events.viewOnUfscSite')}
                  subtitle={hostnameOf(event.info_url)}
                  onPress={() => openExternal(event.info_url!)}
                  chevron
                />
              )}
              {!!event.instagram_url && (
                <Row
                  title={t('events.organizerInstagram')}
                  subtitle={instagramHandle(event.instagram_url)}
                  onPress={() => openExternal(event.instagram_url!)}
                  chevron
                />
              )}
              {saved && savedRecord && (
                <View>
                  <Row
                    title={t('calendarColors.eventColor')}
                    value={
                      savedRecord.color ? colorName(savedRecord.color) : t('calendarColors.default')
                    }
                    onPress={() => {
                      animateNextLayout();
                      setColorOpen((open) => !open);
                    }}
                    accessory={
                      <View className="flex-row items-center gap-2">
                        <View
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: palette.savedEvent(savedRecord).accent }}
                        />
                        <Ionicons
                          name={colorOpen ? 'chevron-up' : 'chevron-down'}
                          size={16}
                          color={colors.grey3}
                        />
                      </View>
                    }
                  />
                  {colorOpen && (
                    <ColorSwatchPicker
                      layout="row"
                      className="pb-4 pt-1"
                      value={savedRecord.color}
                      defaultColor={getSavedEventDefaultColor(savedRecord)}
                      onChange={(c) => setSavedEventColor(event.id, c)}
                    />
                  )}
                </View>
              )}
            </Group>

            {tickets && <EventTickets tickets={tickets} />}

            {!!description && (
              <View>
                <SectionHeader className="px-1" title={t('events.about')} />
                <View className="px-1">
                  <EventDescription text={description} />
                  {tags.length > 0 && (
                    <Text className="mt-4 text-[15px] leading-5 text-muted-foreground">
                      {tags.map(capitalize).join(' · ')}
                    </Text>
                  )}
                </View>
              </View>
            )}
            {!description && tags.length > 0 && (
              <Text className="px-1 text-[15px] leading-5 text-muted-foreground">
                {tags.map(capitalize).join(' · ')}
              </Text>
            )}
          </View>
        </View>
      </ScrollView>

      <CloseButton />
      <SaveButton saved={saved} onPress={toggleSaved} />
      {toast && <SaveToast key={toast.id} label={toast.label} />}

      {hasTickets && (
        <View
          className="absolute bottom-0 left-0 right-0 border-t border-border bg-background px-4 pt-3"
          style={{ paddingBottom: Math.max(bottom, 12) }}>
          <Pressable
            accessibilityRole="link"
            onPress={() => openExternal(event.ticket_url!)}
            className="items-center justify-center rounded-xl active:opacity-85"
            style={{ height: CTA_HEIGHT, backgroundColor: brand.fill, borderCurve: 'continuous' }}>
            <Text
              className="text-[17px] font-semibold text-white"
              maxFontSizeMultiplier={1.25}
              numberOfLines={1}>
              {ctaLabel}
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
};

/** Mesmo desenho do evento: capa 16:10, título, linha de detalhes e o grupo de data e local. */
const EventDetailsSkeleton = () => (
  <SkeletonPulse>
    <View className="bg-foreground/10 w-full" style={{ aspectRatio: 16 / 10 }} />
    <View className="px-4 pt-5">
      <View className="px-1">
        <Bar width="85%" height={28} radius={7} />
        <Bar width="50%" height={28} radius={7} className="mt-2" />
        <Bar width="40%" height={15} className="mt-3" />
      </View>
      <View
        className="mt-6 overflow-hidden rounded-xl bg-card"
        style={{ borderCurve: 'continuous' }}>
        {[0.6, 0.7].map((w, idx) => (
          <View key={idx} className={idx > 0 ? 'ml-4 border-t border-border' : undefined}>
            <View className={cn('py-3 pr-4', idx === 0 && 'pl-4')}>
              <Bar width={`${w * 100}%`} height={17} />
              <Bar width="35%" height={15} className="mt-1.5" />
            </View>
          </View>
        ))}
      </View>
    </View>
  </SkeletonPulse>
);

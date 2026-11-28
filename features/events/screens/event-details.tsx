import { Alert, Platform, Pressable, ScrollView, View } from 'react-native';
import { Image } from '@/ui/image';
import { useEffect, useRef, useState } from 'react';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { usePostHog } from 'posthog-react-native';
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
import { EventAttendance } from '../components/event-attendance';
import { CTA_HEIGHT, EventActionBar } from '../components/event-action-bar';
import { useEventAttendance } from '../hooks/use-event-attendance';
import { useActionSheet } from '@/ui/action-sheet';
import { useMutation } from 'convex/react';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { useMyProfile } from '@/features/profile/hooks/use-my-profile';
import { useToast } from '@/ui/toast';
import { communityErrorMessage } from '@/features/community/utils/community';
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
  const { bottom } = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: event, isLoading } = useEvent(id);
  const { data: tickets } = useCheersTickets(event?.ticket_url);
  const [imageOpen, setImageOpen] = useState(false);
  // Guarda a URL que falhou: se o evento trocar de imagem, a nova tenta de novo.
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const [toast, setToast] = useState<{ id: number; label: string } | null>(null);
  const { saveEvent, unsaveEvent, isEventSaved, getSavedEvent, setSavedEventColor } = useCalendar();
  const palette = useCalendarColors();
  const colorName = useColorName();
  const [colorOpen, setColorOpen] = useState(false);
  // `id` da rota, não `event?.id`: o resumo não precisa esperar o evento chegar.
  const attendance = useEventAttendance(id);
  const actionSheet = useActionSheet();
  // Momento "Presença confirmada" em destaque antes da barra voltar ao normal.
  const [celebrating, setCelebrating] = useState(false);
  const celebrateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => clearTimeout(celebrateTimer.current ?? undefined), []);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    []
  );
  const globalToast = useToast();
  const { profile } = useMyProfile();
  const removeUserEvent = useMutation(api.events.removeUserEvent);
  const deleting = useRef(false);
  const posthog = usePostHog();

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
        posthog.capture('event_saved_to_calendar');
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

  // Não espera o servidor: offline a mutation fica na fila. `setAttending` grava um
  // valor (não alterna), então toques seguidos não dobram o efeito.
  const confirmAttendance = (acknowledgeNotice?: boolean) => {
    if (!event) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCelebrating(true);
    clearTimeout(celebrateTimer.current ?? undefined);
    celebrateTimer.current = setTimeout(() => setCelebrating(false), 1100);

    // Cancelar a presença não tira da agenda; se o servidor recusar, desfaz o que salvou.
    const savedNow = !saved;
    const saving = savedNow
      ? saveEvent(event).catch(() => ({ reminderFailed: true }))
      : Promise.resolve(null);

    let rejected = false;
    const request = attendance.setAttending(true, acknowledgeNotice).then(
      () => 'ok' as const,
      async (error) => {
        rejected = true;
        if (savedNow) {
          await saving;
          await unsaveEvent(event.id).catch(() => {});
        }
        if (!mounted.current) {
          // Resposta atrasada (offline) com a tela já fechada: toast, sem Alert.
          globalToast.show({ message: communityErrorMessage(t, error) });
          return;
        }
        clearTimeout(celebrateTimer.current ?? undefined);
        setCelebrating(false);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        Alert.alert(t('common.error'), communityErrorMessage(t, error));
      }
    );

    if (!savedNow) return;
    // Recusa rápida não mostra "adicionado"; offline o aviso sai mesmo assim.
    const wait = new Promise((resolve) => setTimeout(resolve, 1500));
    Promise.all([saving, Promise.race([request, wait])]).then(([result]) => {
      if (rejected || !mounted.current) return;
      setToast({
        id: Date.now(),
        label: result?.reminderFailed
          ? t('calendarItemSheet.reminderFailed')
          : t('events.addedToCalendar'),
      });
    });
  };

  const handleAttendancePress = () => {
    if (!attendance.canAct || celebrating) return;

    if (attendance.attending) {
      actionSheet.show({
        title: t('attendance.cancelTitle'),
        message: t('attendance.cancelMessage'),
        actions: [
          {
            label: t('attendance.cancel'),
            destructive: true,
            onPress: () => {
              setToast({ id: Date.now(), label: t('attendance.cancelledToast') });
              attendance.setAttending(false).catch((error) => {
                if (mounted.current)
                  Alert.alert(t('common.error'), communityErrorMessage(t, error));
                else globalToast.show({ message: communityErrorMessage(t, error) });
              });
            },
          },
        ],
        cancel: true,
      });
      return;
    }

    if (attendance.needsNotice) {
      // Primeira vez: avisa que nome, foto e curso ficam visíveis antes de confirmar.
      actionSheet.show({
        title: t('attendance.noticeTitle'),
        message: t('attendance.noticeBody'),
        badge: { label: t('attendance.noticeBadge'), icon: 'time-outline' },
        primary: { label: t('attendance.confirm'), onPress: () => confirmAttendance(true) },
        cancel: true,
      });
      return;
    }

    confirmAttendance();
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
          {/* Apagado por quem criou: sem isso, o evento salvo (e o lembrete) ficaria na
              agenda para sempre, sem jeito de tirar. */}
          {id && isEventSaved(id) ? (
            <Button
              variant="tonal"
              className="mt-5"
              onPress={() => {
                unsaveEvent(id);
                router.back();
              }}>
              {t('events.removeFromCalendar')}
            </Button>
          ) : (
            <Button variant="tonal" className="mt-5" onPress={() => router.back()}>
              {t('common.close')}
            </Button>
          )}
        </EmptyState>
      </View>
    );
  }

  // Quem criou o evento pode apagá-lo (eventos dos pipelines não têm dono).
  const isMine = !!profile?._id && event.created_by.userId === profile._id;
  const confirmDelete = async () => {
    if (deleting.current) return;
    const confirmed = await actionSheet.confirm({
      title: t('events.deleteTitle'),
      message: t('events.deleteMessage'),
      confirmLabel: t('events.delete'),
      destructive: true,
    });
    if (!confirmed) return;
    deleting.current = true;
    try {
      await removeUserEvent({ eventId: event.id as Id<'events'> });
      if (saved) unsaveEvent(event.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      globalToast.show({ message: t('events.deleted'), icon: 'trash-outline' });
      router.back();
    } catch (error) {
      // O toast global fica por baixo deste modal: alerta aparece por cima.
      if (mounted.current) Alert.alert(t('common.error'), communityErrorMessage(t, error));
    } finally {
      deleting.current = false;
    }
  };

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
  // `endsAt` do servidor trata datas sem hora como o dia inteiro; sem ele, a data crua.
  const ended = (attendance.summary?.endsAt ?? new Date(event.end_date).getTime()) < Date.now();
  // O botão já aparece ativo assim que `myStatus` (quente na raiz) ou o cache responder.
  const canAttend = !ended && attendance.enabled && (attendance.canAct || attendance.isLoading);
  const attending = attendance.attending;
  const showBar = hasTickets || canAttend;
  const bottomBarHeight = showBar ? CTA_HEIGHT + 12 + Math.max(bottom, 12) : Math.max(bottom, 16);
  const imageSource = eventImageSource(event.image_url === failedImageUrl ? null : event.image_url);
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
            source={imageSource}
            onError={() => setFailedImageUrl(event.image_url)}
            className="w-full bg-muted"
            style={{ aspectRatio: 16 / 10 }}
            contentFit="cover"
          />
          {/* Dica de que a imagem abre em tela cheia. */}
          <View
            pointerEvents="none"
            className="absolute right-3 bottom-3 h-8 w-8 items-center justify-center rounded-full bg-black/45">
            <Ionicons name="expand-outline" size={16} color="white" />
          </View>
        </Pressable>
        <ImageViewer
          source={imageSource}
          visible={imageOpen}
          onClose={() => setImageOpen(false)}
          accessibilityLabel={event.name}
        />

        <View className="px-4 pt-5">
          <View className="px-1">
            <Text className="text-[28px] leading-[34px] font-semibold">{event.name}</Text>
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
                      className="pt-1 pb-4"
                      value={savedRecord.color}
                      defaultColor={getSavedEventDefaultColor(savedRecord)}
                      onChange={(c) => setSavedEventColor(event.id, c)}
                    />
                  )}
                </View>
              )}
            </Group>

            {attendance.summary && (
              <EventAttendance eventId={event.id} summary={attendance.summary} ended={ended} />
            )}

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

            {isMine && (
              <Pressable
                accessibilityRole="button"
                onPress={confirmDelete}
                className="self-center py-3 active:opacity-60">
                <Text className="text-[17px]" style={{ color: colors.destructive }}>
                  {t('events.delete')}
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      </ScrollView>

      <CloseButton />
      <SaveButton saved={saved} onPress={toggleSaved} />
      {toast && <SaveToast key={toast.id} label={toast.label} />}

      {showBar && (
        <EventActionBar
          bottomInset={bottom}
          attendance={
            canAttend
              ? {
                  attending,
                  celebrating,
                  disabled: !attendance.canAct,
                  onPress: handleAttendancePress,
                }
              : null
          }
          tickets={
            hasTickets ? { label: ctaLabel, onPress: () => openExternal(event.ticket_url!) } : null
          }
        />
      )}
    </View>
  );
};

/** Mesmo desenho do evento: capa 16:10, título, linha de detalhes e o grupo de data e local. */
const EventDetailsSkeleton = () => (
  <SkeletonPulse>
    <View className="w-full bg-foreground/10" style={{ aspectRatio: 16 / 10 }} />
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

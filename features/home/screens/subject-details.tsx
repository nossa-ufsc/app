import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { BottomSheetModal, BottomSheetScrollView } from '@gorhom/bottom-sheet';
import Animated, {
  FadeIn,
  FadeOut,
  LayoutAnimationConfig,
  LinearTransition,
} from 'react-native-reanimated';
import { useActionSheet } from '@/ui/action-sheet';
import { useToast } from '@/ui/toast';
import { SwipeableRow } from '@/ui/swipeable-row';
import { useConvexAuth } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { useTranslation } from 'react-i18next';

import { api } from '@/convex/_generated/api';
import { Text } from '@/ui/text';
import { Sheet } from '@/ui/bottom-sheet';
import { SectionHeader } from '@/ui/section-header';
import { useBrand } from '@/theme/brand';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { useColorScheme } from '@/utils/use-color-scheme';
import { i18n } from '@/utils/i18n';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { areClassesConsecutive, timeToMinutes } from '@/utils/time-mapping';
import { cn } from '@/utils/cn';
import { useCachedQuery } from '@/utils/use-cached-query';
import { useCalendar } from '@/features/calendar/hooks/use-calendar';
import { timeAgo } from '@/features/community/utils/community';
import { UserAvatar } from '@/features/profile/components/user-avatar';
import type { CalendarItem, Subject } from '@/types';
import { AbsenceStat, tabular } from '../components/absence-stat';
import { Group, Row } from '@/ui/grouped-list';
import {
  ClassDeadlines,
  shortDate,
  useUpcomingDeadlines,
  type ClassroomSummary,
} from '@/features/community/components/class-deadlines';
import { useSubjectAbsence } from '../hooks/use-subject-absence';
import { SkeletonBlock as Bar, SkeletonPulse } from '@/ui/skeleton';
import {
  MOODLE_URLS,
  type MoodleActivity,
  type MoodleAnnouncement,
  type MoodleGradeItem,
} from '@/features/moodle/api/moodle-client';
import { moodleGroupName } from '@/features/moodle/utils/display-names';
import { openMoodleMaterial } from '@/features/moodle/utils/open-moodle-material';
import { openExternalUrl } from '@/utils/open-external-url';
import { useMoodleStore, type MoodleSubjectGrades } from '@/features/moodle/hooks/use-moodle-store';
import {
  syncMoodleOverview,
  syncMoodleSubjectDetails,
} from '@/features/moodle/hooks/use-moodle-sync';
import { GradeStat } from '@/features/grades/components/grade-stat';
import { GradeComposition } from '@/features/grades/components/grade-composition';
import { useSubjectGrades } from '@/features/grades/hooks/use-subject-grades';
import { itemValueLabel, noCapture, weightLabel } from '@/features/grades/utils/format';

const POSTS_PREVIEW = 3;
/** Com mais avisos novos que isso, a seção mostra os primeiros e um "Mostrar todos". */
const ANNOUNCEMENTS_COLLAPSE_AFTER = 5;
const ANNOUNCEMENTS_PREVIEW = 4;
const ACTIVITIES_COLLAPSE_AFTER = 6;
const ACTIVITIES_PREVIEW = 5;
const MATERIALS_PREVIEW = 4;
const MATERIAL_KIND_KEY = {
  file: 'moodle.materials.file',
  url: 'moodle.materials.link',
  page: 'moodle.materials.page',
} as const;

/** Uma casa decimal com vírgula, como o Moodle e o CAGR mostram as notas. */
const decimal = (value: number) => value.toFixed(1).replace('.', ',');

/** "24,0 %" → 24. Devolve null quando o Moodle não mandou o valor. */
const parsePercent = (raw?: string | null) => {
  if (!raw) return null;
  const value = parseFloat(raw.replace('%', '').replace(',', '.').trim());
  return Number.isFinite(value) ? value : null;
};

/** O CAGR lista cada aula de 50 min separada; aqui viram blocos contínuos por dia. */
const mergeSchedule = (schedule: Subject['schedule']) =>
  [...schedule]
    .sort(
      (a, b) => a.weekDay - b.weekDay || timeToMinutes(a.startTime) - timeToMinutes(b.startTime)
    )
    .reduce<Subject['schedule']>((blocks, slot) => {
      const last = blocks[blocks.length - 1];
      if (
        last &&
        last.weekDay === slot.weekDay &&
        last.room === slot.room &&
        areClassesConsecutive(last.endTime, slot.startTime)
      ) {
        blocks[blocks.length - 1] = { ...last, endTime: slot.endTime };
      } else {
        blocks.push(slot);
      }
      return blocks;
    }, []);

/** Próximas primeiro (mais perto no topo), passadas no fim. */
const byUpcoming = (a: number, b: number, now: number) => {
  const aPast = a < now;
  const bPast = b < now;
  if (aPast !== bPast) return aPast ? 1 : -1;
  return aPast ? b - a : a - b;
};

type Place = { center?: string; room?: string };

type SubjectPosts = FunctionReturnType<typeof api.posts.listSubjectPreview>;

/**
 * O que vem da Convex (sala, datas da turma e posts) chega junto: até as três
 * respostas estarem aqui, as seções da turma mostram um esqueleto no formato
 * esperado, e depois aparecem de uma vez, em vez de cada pedaço empurrar a tela.
 */
type CommunityState =
  | { status: 'signedOut' }
  | { status: 'loading'; expectRoom: boolean }
  | { status: 'ready'; classroom: ClassroomSummary | null; posts: SubjectPosts };

/** Seções que entram depois de a tela abrir aparecem com fade, e as de baixo deslizam. */
const sectionMotion = {
  entering: FadeIn.duration(200),
  layout: LinearTransition.duration(220),
} as const;

export const SubjectDetails = () => {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useColorScheme();
  const subjects = useEnvironmentStore((state) => state.subjects);
  const subject = subjects?.find((s) => s.id === params.id);
  const { show: showActionSheet } = useActionSheet();
  const announcementsSheetRef = useRef<AnnouncementsSheetHandle>(null);
  const [refreshing, setRefreshing] = useState(false);
  const toast = useToast();

  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  // As três em paralelo (as datas não esperam a sala) e com a última resposta
  // guardada, então quem já abriu a matéria vê o formato certo na hora.
  const classroom = useCachedQuery(
    api.classrooms.getClassroomSummary,
    subject ? { subjectCode: subject.code, previewLimit: 0 } : 'skip'
  );
  const upcoming = useUpcomingDeadlines(subject?.code);
  const posts = useCachedQuery(
    api.posts.listSubjectPreview,
    subject ? { subjectCode: subject.code, limit: POSTS_PREVIEW } : 'skip'
  );

  const isFocused = useIsFocused();
  const moodleConnected = useMoodleStore((s) => s.isConnected);

  useEffect(() => {
    if (isFocused && subjects && !subject && router.canGoBack()) {
      router.back();
    }
  }, [isFocused, subjects, subject, router]);

  useEffect(() => {
    if (isFocused && subject && moodleConnected) {
      syncMoodleSubjectDetails(subject.id);
    }
  }, [isFocused, subject, moodleConnected]);

  if (!subjects || !subject) return null;

  const community: CommunityState =
    !isAuthenticated && !authLoading
      ? { status: 'signedOut' }
      : classroom === undefined || posts === undefined || (classroom && upcoming === undefined)
        ? // Sem resposta guardada, aposta pela origem: matérias do CAGR têm sala, as manuais não.
          { status: 'loading', expectRoom: !subject.manual }
        : { status: 'ready', classroom, posts };

  // Puxa tudo do Moodle de novo, ignorando o intervalo de 30 min do sync automático.
  const handleRefresh = async () => {
    if (refreshing) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setRefreshing(true);
    const before = useMoodleStore.getState().lastSyncedAt;
    try {
      await syncMoodleOverview({ force: true });
      await syncMoodleSubjectDetails(subject.id);
    } finally {
      setRefreshing(false);
    }
    const after = useMoodleStore.getState();
    if (after.tokenExpired) {
      toast.show({
        message: t('absences.tokenExpired'),
        icon: 'alert-circle-outline',
      });
    } else if (after.lastSyncedAt === before) {
      // O sync engole erro de rede; se o horário não andou, nada chegou do Moodle.
      toast.show({
        message: t('moodle.unreachable'),
        icon: 'cloud-offline-outline',
      });
    }
  };

  const handleEdit = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({ pathname: '/manage-subjects', params: { subjectId: subject.id } });
  };

  const blocks = mergeSchedule(subject.schedule);

  // Um destino por sala (centro + sala); com mais de um, o sistema pergunta qual.
  const places = blocks
    .filter((b) => b.center)
    .filter((b, i, all) => all.findIndex((o) => o.center === b.center && o.room === b.room) === i);
  const openPlace = (place: Place) =>
    router.push({
      pathname: '/(app)/(tabs)/(map)/map',
      params: { center: place.center, room: place.room ?? '', k: String(Date.now()) },
    });
  const handleMap = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (places.length === 1) return openPlace(places[0]);
    showActionSheet({
      title: t('subjectDetails.openMap'),
      actions: places.map((place) => ({
        label: [place.center, place.room].filter(Boolean).join(' '),
        icon: 'location-outline',
        onPress: () => openPlace(place),
      })),
    });
  };
  const meta = [
    subject.code,
    subject.classGroup ? t('common.classGroup', { group: subject.classGroup }) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <View className="flex-row items-center gap-5">
              {moodleConnected ? (
                <Pressable
                  accessibilityLabel={t('moodle.refresh')}
                  disabled={refreshing}
                  hitSlop={8}
                  onPress={handleRefresh}
                  className={refreshing ? 'opacity-40' : undefined}>
                  <Ionicons name="refresh" size={22} color={colors.primary} />
                </Pressable>
              ) : null}
              {places.length > 0 ? (
                <Pressable
                  accessibilityLabel={t('subjectDetails.openMap')}
                  hitSlop={8}
                  onPress={handleMap}>
                  <Ionicons name="map-outline" size={22} color={colors.primary} />
                </Pressable>
              ) : null}
              <Pressable
                accessibilityLabel={t('subjectDetails.edit')}
                hitSlop={8}
                onPress={handleEdit}>
                <Ionicons name="create-outline" size={23} color={colors.primary} />
              </Pressable>
            </View>
          ),
          unstable_headerRightItems: () => [
            ...(moodleConnected
              ? [
                  {
                    type: 'button' as const,
                    label: t('moodle.refresh'),
                    icon: { type: 'sfSymbol' as const, name: 'arrow.clockwise' as const },
                    onPress: handleRefresh,
                    disabled: refreshing,
                    sharesBackground: false,
                  },
                ]
              : []),
            ...(places.length > 0
              ? [
                  {
                    type: 'button' as const,
                    label: t('subjectDetails.openMap'),
                    icon: { type: 'sfSymbol' as const, name: 'map' as const },
                    onPress: handleMap,
                    sharesBackground: false,
                  },
                ]
              : []),
            {
              type: 'button' as const,
              label: t('subjectDetails.edit'),
              icon: { type: 'sfSymbol' as const, name: 'pencil' as const },
              onPress: handleEdit,
              sharesBackground: false,
            },
          ],
        }}
      />
      <ScrollView
        className="flex-1 bg-background"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="px-4 pt-2 pb-32">
        <SubjectHeader
          subject={subject}
          meta={meta}
          blocks={blocks}
          onOpenPlace={openPlace}
          onOpenAnnouncements={() => announcementsSheetRef.current?.open({ mode: 'list' })}
        />

        {/* O que já está pronto ao abrir não anima; só o que chega depois. */}
        <LayoutAnimationConfig skipEntering>
          <Animated.View layout={LinearTransition.duration(220)} className="mt-6 gap-8">
            <StatusCard subject={subject} refreshing={refreshing} />
            <AnnouncementsSection
              subject={subject}
              onOpen={(item) =>
                announcementsSheetRef.current?.open({ mode: 'item', item, fromList: false })
              }
            />
            <ActivitiesSection subject={subject} community={community} />
            <GradesSection subject={subject} />
            <CommunitySection subject={subject} community={community} />
            <MaterialsSection subject={subject} />
          </Animated.View>
        </LayoutAnimationConfig>
      </ScrollView>

      <AnnouncementsSheet ref={announcementsSheetRef} subject={subject} />
    </>
  );
};

/**
 * O resumo da matéria: faltas contra o limite e a nota contra o 6,0. É o que o
 * aluno abre a tela para saber, então vem antes de tudo e mostra um número só
 * por lado. Tocar nas faltas abre a tela de faltas; o detalhe da nota fica na seção de Notas.
 */
const StatusCard = ({ subject, refreshing }: { subject: Subject; refreshing: boolean }) => {
  const { t } = useTranslation();
  const router = useRouter();
  const { totalAbsences, maxAbsences, remainingAbsences, totalClasses, hasMoodleAttendance } =
    useSubjectAbsence(subject.id);
  const lastSyncedAt = useMoodleStore((s) => s.lastSyncedAt);
  const tokenExpired = useMoodleStore((s) => s.tokenExpired);
  const { resolved } = useSubjectGrades(subject.id);
  // Moodle, notas suas ou ao menos a média geral do Moodle.
  const grades = resolved.mode !== 'empty' || resolved.partialAverage !== null ? resolved : null;
  // De onde vêm os números que aparecem: nota do Moodle nas avaliações (ou só a média
  // geral dele) e/ou notas que a pessoa pôs.
  const gradesFromMoodle =
    Boolean(grades) &&
    (resolved.items.some((i) => i.source === 'moodle') ||
      (resolved.mode !== 'custom' && resolved.moodleTotal !== null));
  const mine = Boolean(grades) && resolved.hasManual;

  const showAbsences = totalClasses > 0;
  const openAbsences = () => {
    Haptics.selectionAsync();
    router.push({ pathname: '/absences/[id]', params: { id: subject.id } });
  };
  const openGrades = () => {
    Haptics.selectionAsync();
    router.push({ pathname: '/grades/[id]', params: { id: subject.id } });
  };
  // Sem horário cadastrado não há limite pra mostrar no card, mas as faltas
  // marcadas continuam acessíveis por uma linha simples.
  const absencesRow = showAbsences ? null : (
    <Group>
      <Row
        title={t('absences.title')}
        value={t('absences.count', { count: totalAbsences })}
        chevron
        onPress={openAbsences}
      />
    </Group>
  );
  if (!showAbsences && !grades) {
    return absencesRow ? <Animated.View {...sectionMotion}>{absencesRow}</Animated.View> : null;
  }

  // Acima de 25% de faltas a aprovação deixa de depender só da nota (e tem
  // professor que aprova mesmo assim), então o card não afirma "Aprovado".
  const overAbsenceLimit = showAbsences && totalAbsences > maxAbsences;
  const fromMoodle = hasMoodleAttendance || gradesFromMoodle;
  const synced = lastSyncedAt ? timeAgo(t, lastSyncedAt) : '';
  const source =
    mine && gradesFromMoodle
      ? t('subjectDetails.sourceMoodleAndMine')
      : t('subjectDetails.sourceMoodle');
  const footer = !fromMoodle
    ? null
    : refreshing
      ? t('subjectDetails.refreshing')
      : tokenExpired
        ? synced
          ? t('subjectDetails.tokenExpiredSynced', { time: synced })
          : t('absences.tokenExpired')
        : synced
          ? t('subjectDetails.sourceSynced', { source, time: synced })
          : t('subjectDetails.sourceOnly', { source });

  return (
    <Animated.View {...sectionMotion}>
      <View
        className="flex-row overflow-hidden rounded-xl bg-card"
        style={{ borderCurve: 'continuous' }}>
        {showAbsences ? (
          <Pressable
            accessibilityRole="button"
            accessibilityHint={t('absences.openHint')}
            onPress={openAbsences}
            className="flex-1 flex-row active:bg-foreground/5">
            <AbsenceStat
              total={totalAbsences}
              max={maxAbsences}
              remaining={remainingAbsences}
              chevron
            />
          </Pressable>
        ) : null}
        {showAbsences && grades ? <View className="my-4 w-px bg-border" /> : null}
        {grades ? (
          <Pressable
            accessibilityRole="button"
            accessibilityHint={t('subjectDetails.openGradesHint')}
            onPress={openGrades}
            {...noCapture}
            className="flex-1 flex-row active:bg-foreground/5">
            <GradeStat resolved={grades} overAbsenceLimit={overAbsenceLimit} chevron compact />
          </Pressable>
        ) : null}
      </View>
      {footer ? (
        <Text className="mt-2 px-4 text-[13px] leading-[18px] text-muted-foreground">{footer}</Text>
      ) : null}
      {absencesRow ? <View className="mt-6">{absencesRow}</View> : null}
    </Animated.View>
  );
};

/**
 * Nome e turma da matéria; tocar abre o que é consulta e não muda no semestre:
 * professores, dias e salas, o link do Moodle e o histórico de avisos.
 */
const SubjectHeader = ({
  subject,
  meta,
  blocks,
  onOpenPlace,
  onOpenAnnouncements,
}: {
  subject: Subject;
  meta: string;
  blocks: Subject['schedule'];
  onOpenPlace: (place: Place) => void;
  onOpenAnnouncements: () => void;
}) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const [expanded, setExpanded] = useState(false);
  const weekdays = t('common.weekdaysFull', { returnObjects: true }) as string[];
  const courseLink = useMoodleStore((s) =>
    s.isConnected ? s.coursesBySubjectId[subject.id] : undefined
  );
  const announcements = useMoodleStore((s) => s.announcementsBySubjectId[subject.id]) ?? [];

  const hasDetails = subject.professors.length > 0 || blocks.length > 0 || Boolean(courseLink);

  const toggle = () => {
    Haptics.selectionAsync();
    setExpanded((value) => !value);
  };

  return (
    <View>
      <Pressable
        disabled={!hasDetails}
        onPress={toggle}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityHint={
          expanded ? t('subjectDetails.hideDetailsHint') : t('subjectDetails.showDetailsHint')
        }
        className="px-1 active:opacity-60">
        <Text className="text-[28px] leading-[34px] font-semibold">{subject.name}</Text>
        <View className="mt-1 flex-row items-center gap-1">
          {meta || hasDetails ? (
            <Text className="text-[15px] text-muted-foreground" style={tabular}>
              {meta || t('absences.details')}
            </Text>
          ) : null}
          {hasDetails ? (
            <Ionicons
              name={expanded ? 'chevron-up' : 'chevron-down'}
              size={14}
              color={colors.grey}
            />
          ) : null}
        </View>
      </Pressable>

      {expanded ? (
        <Animated.View
          entering={FadeIn.duration(220)}
          exiting={FadeOut.duration(140)}
          className="mt-4">
          <Group>
            {subject.professors.length > 0 ? (
              <Row
                key="professors"
                title={subject.professors.join(', ')}
                subtitle={t('subjectDetails.professors', { count: subject.professors.length })}
              />
            ) : null}
            {blocks.map((block) => (
              <Row
                key={`${block.weekDay}-${block.startTime}-${block.center ?? ''}-${block.room ?? ''}`}
                title={weekdays[block.weekDay]}
                subtitle={[block.center, block.room].filter(Boolean).join(' ') || null}
                value={`${block.startTime}–${block.endTime}`}
                chevron={Boolean(block.center)}
                onPress={
                  block.center
                    ? () => {
                        Haptics.selectionAsync();
                        onOpenPlace(block);
                      }
                    : undefined
                }
              />
            ))}
            {announcements.length > 0 ? (
              <Row
                key="announcements"
                title={t('subjectDetails.allAnnouncements')}
                value={String(announcements.length)}
                chevron
                onPress={onOpenAnnouncements}
              />
            ) : null}
            {courseLink ? (
              <Row
                key="moodle"
                title={t('subjectDetails.openInMoodle')}
                tint
                chevron
                onPress={() => {
                  Haptics.selectionAsync();
                  openExternalUrl(
                    `${MOODLE_URLS.base}/course/view.php?id=${courseLink.courseId}`
                  ).catch(() => {});
                }}
              />
            ) : null}
          </Group>
        </Animated.View>
      ) : null}
    </View>
  );
};

type ReaderContent =
  { mode: 'list' } | { mode: 'item'; item: MoodleAnnouncement; fromList: boolean };

/**
 * Avisos que a pessoa ainda não leu. Abrir um aviso (ou arrastar) marca como
 * lido e ele sai daqui; sem nenhum novo, a seção some. O histórico completo
 * fica nos detalhes do cabeçalho.
 */
const AnnouncementsSection = ({
  subject,
  onOpen,
}: {
  subject: Subject;
  onOpen: (item: MoodleAnnouncement) => void;
}) => {
  const [showAll, setShowAll] = useState(false);
  const { t } = useTranslation();
  const brand = useBrand();
  const toast = useToast();
  const announcements = useMoodleStore((s) => s.announcementsBySubjectId[subject.id]);
  const read = useMoodleStore((s) => s.readAnnouncementIds[subject.id]);
  const markRead = useMoodleStore((s) => s.markAnnouncementsRead);
  const markUnread = useMoodleStore((s) => s.markAnnouncementUnread);

  const readSet = new Set(read ?? []);
  const unread = (announcements ?? [])
    .filter((item) => !readSet.has(item.id))
    .sort((a, b) => b.postedAt - a.postedAt);

  if (unread.length === 0) return null;

  const collapsible = unread.length > ANNOUNCEMENTS_COLLAPSE_AFTER;
  const visible = collapsible && !showAll ? unread.slice(0, ANNOUNCEMENTS_PREVIEW) : unread;

  const markOne = (item: MoodleAnnouncement) => {
    markRead(subject.id, [item.id]);
    toast.undoable({
      message: t('subjectDetails.announcementsMarkedRead', { count: 1 }),
      icon: 'checkmark-circle-outline',
      undo: () => markUnread(subject.id, item.id),
    });
  };

  const markAll = () => {
    const ids = unread.map((item) => item.id);
    markRead(subject.id, ids);
    toast.undoable({
      message: t('subjectDetails.announcementsMarkedRead', { count: ids.length }),
      icon: 'checkmark-circle-outline',
      undo: () => ids.forEach((id) => markUnread(subject.id, id)),
    });
  };

  return (
    <Animated.View {...sectionMotion}>
      <SectionHeader
        className="px-1"
        title={t('subjectDetails.announcements')}
        detail={t('subjectDetails.newCount', { count: unread.length })}
        action={t('subjectDetails.markRead', { count: unread.length })}
        onAction={markAll}
      />
      <Group>
        {visible.map((item, index) => (
          <SwipeableRow
            key={item.id}
            hintKey={index === 0 ? 'announcement-row-swipe' : undefined}
            trailing={[
              {
                label: t('subjectDetails.read'),
                icon: 'checkmark',
                color: brand.fill,
                onPress: () => markOne(item),
              },
            ]}>
            <Row
              title={item.title || t('subjectDetails.untitledAnnouncement')}
              subtitle={[item.author, timeAgo(t, item.postedAt)].filter(Boolean).join(' · ')}
              chevron
              onPress={() => {
                Haptics.selectionAsync();
                onOpen(item);
              }}
            />
          </SwipeableRow>
        ))}
        {collapsible ? (
          <Row
            title={
              showAll
                ? t('subjectDetails.showLess')
                : t('subjectDetails.showAllAnnouncements', { count: unread.length })
            }
            tint
            accessory={
              <Ionicons
                name={showAll ? 'chevron-up' : 'chevron-down'}
                size={16}
                color={brand.ink}
              />
            }
            onPress={() => {
              Haptics.selectionAsync();
              setShowAll((value) => !value);
            }}
          />
        ) : null}
      </Group>
    </Animated.View>
  );
};

type AnnouncementsSheetHandle = { open: (content: ReaderContent) => void };

/**
 * Um sheet para ler avisos: direto num aviso (vindo da lista de novos) ou no
 * histórico, com volta para a lista. Abrir não marca como lido: só o botão do
 * aviso, o swipe e o "Marcar como lidos" da seção.
 *
 * Abre de forma imperativa (`open`) e nunca limpa o conteúdo ao fechar: o
 * `onDismiss` chega depois da animação, e se limpasse o estado ele podia
 * esvaziar um sheet que já tinha sido reaberto nesse meio-tempo.
 */
const AnnouncementsSheet = ({
  subject,
  ref,
}: {
  subject: Subject;
  ref: React.Ref<AnnouncementsSheetHandle>;
}) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const sheetRef = useRef<BottomSheetModal>(null);
  const pendingPresent = useRef(false);
  const [content, setContent] = useState<ReaderContent | null>(null);
  const announcements = useMoodleStore((s) => s.announcementsBySubjectId[subject.id]) ?? [];
  const read = useMoodleStore((s) => s.readAnnouncementIds[subject.id]);
  const markRead = useMoodleStore((s) => s.markAnnouncementsRead);
  const markUnread = useMoodleStore((s) => s.markAnnouncementUnread);

  const show = (next: ReaderContent) => setContent(next);

  useEffect(() => {
    if (content && pendingPresent.current) {
      pendingPresent.current = false;
      sheetRef.current?.present();
    }
  }, [content]);

  useImperativeHandle(ref, () => ({
    open: (next) => {
      pendingPresent.current = true;
      show(next);
    },
  }));

  const readSet = new Set(read ?? []);
  const sorted = [...announcements].sort((a, b) => b.postedAt - a.postedAt);

  const toggleRead = (item: MoodleAnnouncement, fromList: boolean) => {
    Haptics.selectionAsync();
    if (readSet.has(item.id)) {
      markUnread(subject.id, item.id);
      return;
    }
    markRead(subject.id, [item.id]);
    if (fromList) show({ mode: 'list' });
    else sheetRef.current?.dismiss();
  };

  // Chave por tela: trocar de lista para aviso remonta a rolagem no topo, senão
  // o aviso (mais curto) abria rolado para fora da área visível.
  const contentKey = content?.mode === 'item' ? `item-${content.item.id}` : 'list';

  return (
    <Sheet ref={sheetRef} enableDynamicSizing>
      <BottomSheetScrollView key={contentKey} contentContainerClassName="pt-2 pb-10">
        {content?.mode === 'item' ? (
          <View className="px-5">
            {content.fromList ? (
              <Pressable
                hitSlop={10}
                onPress={() => show({ mode: 'list' })}
                className="mb-3 flex-row items-center gap-1 self-start active:opacity-60">
                <Ionicons name="chevron-back" size={16} color={brand.ink} />
                <Text className="text-[15px]" style={{ color: brand.ink }}>
                  {t('subjectDetails.allAnnouncements')}
                </Text>
              </Pressable>
            ) : null}
            <Text className="text-[20px] leading-6 font-semibold">
              {content.item.title || t('subjectDetails.untitledAnnouncement')}
            </Text>
            <Text className="mt-1 text-[13px] text-muted-foreground">
              {[
                content.item.author,
                new Date(content.item.postedAt).toLocaleDateString(getDateLocale(), {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            <Text selectable className="mt-4 text-[15px] leading-6 text-foreground">
              {content.item.body || t('subjectDetails.noAnnouncementBody')}
            </Text>
            <Pressable
              onPress={() => toggleRead(content.item, content.fromList)}
              className="mt-6 h-11 flex-row items-center justify-center gap-2 rounded-xl bg-foreground/5 active:bg-foreground/10"
              style={{ borderCurve: 'continuous' }}>
              <Ionicons
                name={readSet.has(content.item.id) ? 'mail-unread-outline' : 'checkmark'}
                size={18}
                color={brand.ink}
              />
              <Text className="text-[15px] font-medium" style={{ color: brand.ink }}>
                {readSet.has(content.item.id)
                  ? t('subjectDetails.markUnread')
                  : t('subjectDetails.markRead', { count: 1 })}
              </Text>
            </Pressable>
          </View>
        ) : content?.mode === 'list' ? (
          <View>
            <Text className="mb-3 px-5 text-[20px] leading-6 font-semibold">
              {t('subjectDetails.announcements')}
            </Text>
            {sorted.map((item, index) => {
              const isUnread = !readSet.has(item.id);
              return (
                <Pressable
                  key={item.id}
                  onPress={() => {
                    Haptics.selectionAsync();
                    show({ mode: 'item', item, fromList: true });
                  }}
                  className="flex-row items-start gap-3 px-5 active:bg-foreground/5">
                  <View className="w-2 pt-[19px]">
                    {isUnread ? (
                      <View
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: brand.fill }}
                      />
                    ) : null}
                  </View>
                  <View className={cn('flex-1 py-3', index > 0 && 'border-t border-border')}>
                    <Text
                      className={cn('text-[17px] leading-[22px]', isUnread && 'font-medium')}
                      numberOfLines={2}>
                      {item.title || t('subjectDetails.untitledAnnouncement')}
                    </Text>
                    <Text className="mt-0.5 text-[15px] leading-5 text-muted-foreground">
                      {[item.author, timeAgo(t, item.postedAt)].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </BottomSheetScrollView>
    </Sheet>
  );
};

const ActivitiesSection = ({
  subject,
  community,
}: {
  subject: Subject;
  community: CommunityState;
}) => {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors } = useColorScheme();
  const toast = useToast();
  const brand = useBrand();
  const { getItemsBySubject, removeItem, restoreItem } = useCalendar();
  const calendarItems = getItemsBySubject(subject);

  const moodleActivities = useMoodleStore((s) => s.activitiesBySubjectId[subject.id]) ?? [];
  const moodleByExternal = new Map(moodleActivities.map((a) => [a.externalId, a]));
  // Entregas do Moodle que não estão na agenda (sincronização desligada ou
  // atividade antiga) aparecem mesmo assim, só para leitura.
  const inCalendar = new Set(calendarItems.map((item) => item.externalId).filter(Boolean));
  const moodleOnly = moodleActivities.filter((a) => !inCalendar.has(a.externalId));

  const now = Date.now();
  const entries = [
    ...calendarItems.map((item) => ({
      kind: 'calendar' as const,
      item,
      time: new Date(item.date).getTime(),
    })),
    ...moodleOnly.map((activity) => ({
      kind: 'moodle' as const,
      activity,
      time: activity.dueDate,
    })),
  ].sort((a, b) => byUpcoming(a.time, b.time, now));

  const [showAll, setShowAll] = useState(false);
  const collapsible = entries.length > ACTIVITIES_COLLAPSE_AFTER;
  // Ordenadas com as próximas primeiro, então recolher esconde as mais antigas.
  const visible = collapsible && !showAll ? entries.slice(0, ACTIVITIES_PREVIEW) : entries;

  const deleteItem = (item: CalendarItem) => {
    removeItem(item.id);
    toast.undoable({ message: t('calendarItemSheet.deleted'), undo: () => restoreItem(item) });
  };

  const moodleActivityUrl = (activity: MoodleActivity) =>
    activity.url ??
    (activity.cmid ? `${MOODLE_URLS.base}/mod/assign/view.php?id=${activity.cmid}` : null);

  const openMoodleActivity = (url: string) => {
    Haptics.selectionAsync();
    openExternalUrl(url).catch(() => {});
  };

  return (
    <Animated.View layout={sectionMotion.layout} className="gap-8">
      <View>
        <SectionHeader
          className="px-1"
          title={t('subjectActivities.mine')}
          action={t('subjectActivities.add')}
          onAction={() =>
            router.push({ pathname: '/calendar-item', params: { subjectId: subject.id } })
          }
        />
        <Group>
          {entries.length === 0 ? <Row subtitle={t('subjectDetails.noActivities')} /> : null}
          {visible.map((entry, index) => {
            if (entry.kind === 'moodle') {
              const { activity } = entry;
              const url = moodleActivityUrl(activity);
              return (
                <Row
                  key={activity.externalId}
                  title={activity.title || t('subjectDetails.untitledActivity')}
                  value={shortDate(activity.dueDate)}
                  onPress={url ? () => openMoodleActivity(url) : undefined}>
                  <MoodleStatus status={activity.status} />
                </Row>
              );
            }
            const { item } = entry;
            const moodleAct = item.externalId ? moodleByExternal.get(item.externalId) : undefined;
            return (
              <SwipeableRow
                key={item.id}
                hintKey={index === 0 ? 'calendar-item-row-swipe' : undefined}
                trailing={[
                  {
                    label: t('common.delete'),
                    icon: 'trash-outline',
                    color: colors.destructive,
                    onPress: () => deleteItem(item),
                  },
                ]}>
                <Row
                  title={item.title}
                  subtitle={
                    item.source === 'moodle' ? null : t(`calendarItemSheet.types.${item.type}`)
                  }
                  value={shortDate(item.date)}
                  onPress={() =>
                    router.push({ pathname: '/calendar-item', params: { itemId: item.id } })
                  }>
                  {item.source === 'moodle' ? <MoodleStatus status={moodleAct?.status} /> : null}
                </Row>
              </SwipeableRow>
            );
          })}
          {collapsible ? (
            <Row
              title={
                showAll
                  ? t('subjectDetails.showLess')
                  : t('subjectDetails.showAllActivities', { count: entries.length })
              }
              tint
              accessory={
                <Ionicons
                  name={showAll ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={brand.ink}
                />
              }
              onPress={() => {
                Haptics.selectionAsync();
                setShowAll((value) => !value);
              }}
            />
          ) : null}
        </Group>
      </View>

      {community.status === 'ready' && community.classroom ? (
        <Animated.View {...sectionMotion}>
          <ClassDeadlines subject={subject} />
        </Animated.View>
      ) : community.status === 'loading' && community.expectRoom ? (
        <Animated.View layout={sectionMotion.layout}>
          <SectionSkeleton rows={[0.6, 0.45]} footer />
        </Animated.View>
      ) : null}
    </Animated.View>
  );
};

/**
 * Esqueleto de uma seção agrupada: título e linhas no mesmo tamanho das reais,
 * para a troca pelo conteúdo não mudar a altura da tela.
 */
const SectionSkeleton = ({
  rows,
  header = true,
  footer = false,
}: {
  rows: number[];
  header?: boolean;
  footer?: boolean;
}) => (
  <SkeletonPulse>
    {header ? (
      <View className="mb-3 h-[22px] justify-center px-1">
        <Bar width={120} height={15} />
      </View>
    ) : null}
    <View className="overflow-hidden rounded-xl bg-card" style={{ borderCurve: 'continuous' }}>
      {rows.map((w, idx) => (
        <View key={idx}>
          {idx > 0 ? <View className="ml-4 h-px bg-border" /> : null}
          <View className="px-4 py-3">
            <Bar width={`${w * 100}%`} height={15} />
            <Bar width={120} height={11} className="mt-2" />
          </View>
        </View>
      ))}
    </View>
    {footer ? (
      <View className="mt-2 h-[18px] justify-center px-4">
        <Bar width="70%" height={11} />
      </View>
    ) : null}
  </SkeletonPulse>
);

/** "Moodle · Entregue": a origem em cinza e só o que pede ação ganha cor. */
const MoodleStatus = ({ status }: { status?: MoodleActivity['status'] }) => {
  const { t } = useTranslation();
  const label =
    status === 'submitted'
      ? t('subjectDetails.activityStatus.submitted')
      : status === 'overdue'
        ? t('subjectDetails.activityStatus.overdue')
        : status
          ? t('subjectDetails.activityStatus.pending')
          : null;
  return (
    <Text className="mt-0.5 text-[15px] leading-5 text-muted-foreground" numberOfLines={1}>
      Moodle
      {label ? (
        <Text
          className={cn(
            'text-[15px] leading-5',
            status === 'overdue'
              ? 'text-destructive'
              : status === 'pending'
                ? 'text-yellow-600 dark:text-yellow-500'
                : 'text-muted-foreground'
          )}>
          {` · ${label}`}
        </Text>
      ) : null}
    </Text>
  );
};

const stripFeedbackHtml = (raw?: string) =>
  raw
    ? raw
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    : '';

type GradePart = {
  key: string;
  name: string;
  /** Peso no total, quando o Moodle informa ("30%"). */
  weight: string | null;
  grade: string | null;
  /** Pontos (de 0 a 10) que a parte somou na média. */
  points: number | null;
  items: MoodleGradeItem[];
};

const itemPoints = (item: MoodleGradeItem) => {
  const pct = parsePercent(item.contributionToCourseTotal);
  return pct === null ? null : pct / 10;
};

const sumPoints = (items: MoodleGradeItem[]) => {
  const values = items.map(itemPoints).filter((v): v is number => v !== null);
  return values.length > 0 ? values.reduce((a, b) => a + b, 0) : null;
};

const compactWeight = (raw?: string | null) => {
  const pct = parsePercent(raw);
  if (pct === null) return null;
  return `${Number.isInteger(pct) ? pct : decimal(pct)}%`;
};

/** Agrupa as avaliações como no Moodle (E, PI, TF…); sem categorias, cada item é uma parte. */
const toGradeParts = (grades: MoodleSubjectGrades): GradePart[] => {
  const groups = grades.groups ?? [];
  const hasGroups = groups.length > 1 || (groups.length === 1 && groups[0].categoryId !== 'root');
  if (hasGroups) {
    return groups.map((group) => ({
      key: group.categoryId,
      name: moodleGroupName(group.name, group.categoryId),
      // Avaliações soltas (fora de categoria) não têm peso de grupo: com uma só, vale o dela.
      weight: compactWeight(
        group.weightFormatted ?? (group.items.length === 1 ? group.items[0].weightformatted : null)
      ),
      // Categoria sem total no Moodle mas com uma avaliação só: a nota dela é a do grupo.
      grade:
        group.gradeFormatted ??
        (group.items.length === 1 && group.items[0].gradeformatted !== '-'
          ? group.items[0].gradeformatted
          : null),
      points: sumPoints(group.items),
      items: group.items,
    }));
  }
  return (grades.items ?? []).map((item) => ({
    key: String(item.id),
    name: item.itemname ?? i18n.t('grades.itemFallback'),
    weight: compactWeight(item.weightformatted),
    grade: item.gradeformatted && item.gradeformatted !== '-' ? item.gradeformatted : null,
    points: itemPoints(item),
    items: [],
  }));
};

const GradesSection = ({ subject }: { subject: Subject }) => {
  const { t } = useTranslation();
  const router = useRouter();
  const { moodle, resolved } = useSubjectGrades(subject.id);
  const { colors } = useColorScheme();
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const openGrades = () => {
    Haptics.selectionAsync();
    router.push({ pathname: '/grades/[id]', params: { id: subject.id } });
  };

  // Nada de nota ainda: só o caminho pra montar as avaliações.
  if (resolved.mode === 'empty' && resolved.partialAverage === null) {
    return (
      <Animated.View {...sectionMotion}>
        <SectionHeader className="px-1" title={t('grades.title')} />
        <Group>
          <Row title={t('subjectDetails.grades.setUp')} tint chevron onPress={openGrades} />
        </Group>
      </Animated.View>
    );
  }

  const { isFinal } = resolved;
  // Só o Moodle, sem nada seu: mostra as categorias dele, que abrem nas avaliações.
  const moodleOnly = resolved.mode === 'moodle' && !resolved.hasManual && moodle ? moodle : null;
  const parts = moodleOnly ? toGradeParts(moodleOnly) : [];

  const footer =
    !isFinal && resolved.mode === 'empty' ? t('subjectDetails.grades.onlyAverage') : undefined;

  const toggle = (key: string) => {
    Haptics.selectionAsync();
    setOpen((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const rows = moodleOnly
    ? parts.flatMap((part) => {
        const expandable = part.items.length > 0;
        const isOpen = Boolean(open[part.key]);
        const subtitle = [
          part.weight ? t('grades.weight', { weight: part.weight }) : null,
          part.points !== null
            ? t('subjectDetails.grades.points', { points: decimal(part.points) })
            : null,
        ]
          .filter(Boolean)
          .join(' · ');
        return [
          <Row
            key={part.key}
            title={part.name}
            subtitle={subtitle || null}
            value={part.grade ?? '—'}
            onPress={expandable ? () => toggle(part.key) : undefined}
            accessory={
              expandable ? (
                <Ionicons
                  name={isOpen ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={colors.grey3}
                />
              ) : undefined
            }
          />,
          ...(isOpen ? part.items.map((item) => <GradeItemRow key={item.id} item={item} />) : []),
        ];
      })
    : resolved.items.map((item) => (
        <Row
          key={item.key}
          title={item.name}
          subtitle={
            [
              item.weightPct > 0
                ? t('grades.weight', { weight: weightLabel(item.weightPct) })
                : null,
              item.source === 'manual' ? t('grades.yourGrade') : null,
            ]
              .filter(Boolean)
              .join(' · ') || null
          }
          value={itemValueLabel(item)}
        />
      ));

  return (
    <Animated.View {...sectionMotion} {...noCapture}>
      <SectionHeader
        className="px-1"
        title={t('grades.title')}
        detail={isFinal ? t('grades.itemsClosed') : undefined}
      />
      <Group footer={footer}>
        {resolved.earnedPoints !== null ? <GradeComposition resolved={resolved} /> : null}
        {rows.length > 0 ? (
          rows
        ) : (
          // Só a média geral, sem as avaliações separadas.
          <Row
            title={isFinal ? t('grades.finalGrade') : t('grades.partialAverage')}
            value={resolved.partialAverage !== null ? decimal(resolved.partialAverage) : null}
          />
        )}
        <Row
          title={
            resolved.mode === 'empty'
              ? t('subjectDetails.grades.setUp')
              : t('subjectDetails.grades.viewAndEdit')
          }
          tint
          chevron
          onPress={openGrades}
        />
      </Group>
    </Animated.View>
  );
};

const GradeItemRow = ({ item }: { item: MoodleGradeItem }) => {
  const { t } = useTranslation();
  const feedback = stripFeedbackHtml(item.feedback);
  const points = itemPoints(item);
  const meta = [
    item.weightformatted && item.weightformatted !== '-'
      ? t('grades.weight', { weight: compactWeight(item.weightformatted) })
      : null,
    points !== null && points > 0
      ? t('subjectDetails.grades.points', { points: decimal(points) })
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const value =
    item.gradeformatted && item.gradeformatted !== '-'
      ? item.grademax
        ? `${item.gradeformatted} / ${item.grademax}`
        : item.gradeformatted
      : '—';

  return (
    <View className="flex-row items-start gap-3 py-2.5 pr-4 pl-8">
      <View className="flex-1">
        <Text className="text-[15px] leading-5" numberOfLines={2}>
          {item.itemname ?? t('grades.itemFallback')}
        </Text>
        {meta ? (
          <Text className="mt-0.5 text-[13px] leading-[18px] text-muted-foreground">{meta}</Text>
        ) : null}
        {feedback ? (
          <Text className="mt-1 text-[13px] leading-[18px] text-foreground/80" selectable>
            {`“${feedback}”`}
          </Text>
        ) : null}
      </View>
      <Text className="text-[15px] leading-5 text-muted-foreground" style={tabular}>
        {value}
      </Text>
    </View>
  );
};

const MaterialsSection = ({ subject }: { subject: Subject }) => {
  const { t } = useTranslation();
  const router = useRouter();
  const topics = useMoodleStore((s) => s.materialsBySubjectId[subject.id]);

  if (!topics || topics.length === 0) return null;

  const allItems = topics.flatMap((topic) => topic.items);
  if (allItems.length === 0) return null;

  const openAll = () =>
    router.push({ pathname: '/moodle-materials/[id]', params: { id: subject.id } });

  return (
    <Animated.View {...sectionMotion}>
      <SectionHeader className="px-1" title={t('moodle.materials.title')} />
      <Group>
        {allItems.slice(0, MATERIALS_PREVIEW).map((item) => (
          <Row
            key={item.id}
            title={item.name}
            subtitle={t(MATERIAL_KIND_KEY[item.kind])}
            chevron
            onPress={() => {
              Haptics.selectionAsync();
              openMoodleMaterial(item).catch(() => {});
            }}
          />
        ))}
        {allItems.length > MATERIALS_PREVIEW ? (
          <Row
            title={t('subjectDetails.showAllMaterials', { count: allItems.length })}
            tint
            chevron
            onPress={openAll}
          />
        ) : null}
      </Group>
    </Animated.View>
  );
};

const CommunitySection = ({
  subject,
  community,
}: {
  subject: Subject;
  community: CommunityState;
}) => {
  const { t } = useTranslation();
  const router = useRouter();
  const classroom = community.status === 'ready' ? community.classroom : null;
  const header = (
    <SectionHeader
      className="px-1"
      title={t('subjectRoom.title')}
      action={classroom ? t('subjectRoom.write') : undefined}
      onAction={() =>
        router.push({
          pathname: '/new-post',
          params: { scope: 'subject', subjectCode: subject.code },
        })
      }
    />
  );

  if (community.status === 'signedOut') {
    return (
      <Animated.View {...sectionMotion}>
        {header}
        <Group>
          <Row subtitle={t('subjectRoom.notEnrolled')} />
        </Group>
      </Animated.View>
    );
  }

  if (community.status === 'loading') {
    return (
      <Animated.View layout={sectionMotion.layout}>
        {header}
        {community.expectRoom ? (
          <View className="mb-4">
            <SectionSkeleton header={false} rows={[0.4]} />
          </View>
        ) : null}
        <SectionSkeleton header={false} rows={[0.72, 0.56]} />
      </Animated.View>
    );
  }

  const latest = community.posts;
  const otherCount = Math.max(0, (classroom?.classSize ?? 1) - 1);
  const openRoom = () => router.push({ pathname: '/room/[id]', params: { id: subject.id } });
  // A matéria não está na grade deste semestre (ou é antiga): sem sala.
  const noRoom = classroom === null;

  return (
    <Animated.View layout={sectionMotion.layout}>
      {header}
      <Animated.View entering={sectionMotion.entering}>
        {classroom ? (
          <View className="mb-4">
            <Group>
              <Row
                title={t('subjectRoom.classTitle', { group: classroom.classGroup })}
                subtitle={
                  otherCount > 0
                    ? t('subjectRoom.classSize', { count: otherCount })
                    : t('subjectRoom.firstInClass')
                }
                onPress={openRoom}
                chevron
              />
            </Group>
          </View>
        ) : null}
        <Group footer={noRoom && latest.length > 0 ? t('subjectDetails.noRoomHint') : undefined}>
          {latest.length === 0 ? (
            <Row
              subtitle={noRoom ? t('subjectDetails.noRoomHint') : t('subjectRoom.emptySubtitle')}
            />
          ) : null}
          {latest.map((post) => (
            <Row
              key={post._id}
              title={post.title}
              onPress={() => router.push({ pathname: '/post/[id]', params: { id: post._id } })}>
              <View className="mt-1 flex-row items-center gap-1.5">
                {post.author ? (
                  <UserAvatar
                    name={post.author.displayName}
                    avatarUrl={post.author.avatarUrl}
                    size={18}
                  />
                ) : null}
                <Text
                  className="shrink text-[15px] leading-5 text-muted-foreground"
                  numberOfLines={1}>
                  {[
                    post.author?.displayName,
                    t(`community.flairs.${post.flair}`),
                    timeAgo(t, post.createdAt),
                    t('subjectRoom.comments', { count: post.commentsCount }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
            </Row>
          ))}
          {classroom && latest.length > 0 ? (
            <Row title={t('subjectRoom.seeAll')} tint onPress={openRoom} chevron />
          ) : null}
        </Group>
      </Animated.View>
    </Animated.View>
  );
};

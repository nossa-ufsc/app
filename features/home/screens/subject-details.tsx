import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, View } from 'react-native';
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { BottomSheetModal, BottomSheetScrollView } from '@gorhom/bottom-sheet';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { useActionSheet } from '@/ui/action-sheet';
import { useToast } from '@/ui/toast';
import { SwipeableRow } from '@/ui/swipeable-row';
import { useConvexAuth, useQuery } from 'convex/react';
import { useTranslation } from 'react-i18next';

import { api } from '@/convex/_generated/api';
import { Text } from '@/ui/text';
import { Sheet } from '@/ui/bottom-sheet';
import { SectionHeader } from '@/ui/section-header';
import { ProgressIndicator } from '@/ui/progress-indicator';
import { useBrand } from '@/theme/brand';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { useColorScheme } from '@/utils/use-color-scheme';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { areClassesConsecutive, timeToMinutes } from '@/utils/time-mapping';
import { cn } from '@/utils/cn';
import { useCalendar } from '@/features/calendar/hooks/use-calendar';
import { timeAgo } from '@/features/community/utils/community';
import { UserAvatar } from '@/features/profile/components/user-avatar';
import type { CalendarItem, Subject } from '@/types';
import { AbsenceSheet } from '../components/absence-sheet';
import { Group, Row } from '@/ui/grouped-list';
import {
  ClassDeadlines,
  shortDate,
  type ClassroomSummary,
} from '@/features/community/components/class-deadlines';
import { getAbsenceRisk, useSubjectAbsence } from '../hooks/use-subject-absence';
import { SkeletonBlock as Bar, SkeletonPulse } from '@/ui/skeleton';
import {
  MOODLE_URLS,
  type MoodleActivity,
  type MoodleAnnouncement,
  type MoodleGradeItem,
} from '@/features/moodle/api/moodle-client';
import { useMoodleStore, type MoodleSubjectGrades } from '@/features/moodle/hooks/use-moodle-store';
import {
  syncMoodleOverview,
  syncMoodleSubjectDetails,
} from '@/features/moodle/hooks/use-moodle-sync';
import { PASSING_GRADE, simulateMoodleGrades } from '@/features/moodle/utils/grade-simulator';

const POSTS_PREVIEW = 3;
const NO_ROOM_HINT =
  'A sala da turma só existe pras matérias em que você tá matriculado neste semestre.';
/** Com mais avisos novos que isso, a seção mostra os primeiros e um "Mostrar todos". */
const ANNOUNCEMENTS_COLLAPSE_AFTER = 5;
const ANNOUNCEMENTS_PREVIEW = 4;
const ACTIVITIES_COLLAPSE_AFTER = 6;
const ACTIVITIES_PREVIEW = 5;
const MATERIALS_PREVIEW = 4;
const tabular = { fontVariant: ['tabular-nums' as const] };

/** Uma casa decimal com vírgula, como o Moodle e o CAGR mostram as notas. */
const decimal = (value: number) => value.toFixed(1).replace('.', ',');

/** Nota que ainda falta tirar: arredonda pra cima, pra nunca prometer menos que o necessário. */
const neededDecimal = (value: number) => decimal(Math.ceil(value * 10 - 1e-9) / 10);

/** "5,75", "7,4" e "8,0": duas casas só quando a segunda importa. */
const gradeLabel = (value: number) => {
  const hundredths = Math.round(value * 100);
  return hundredths % 10 === 0
    ? decimal(hundredths / 100)
    : (hundredths / 100).toFixed(2).replace('.', ',');
};

/** Posição de uma nota de 0 a 10 na régua, em %. */
const gradePosition = (value: number) => `${Math.min(100, Math.max(0, value * 10))}%` as const;

/** "24,0 %" → 24. Devolve null quando o Moodle não mandou o valor. */
const parsePercent = (raw?: string | null) => {
  if (!raw) return null;
  const value = parseFloat(raw.replace('%', '').replace(',', '.').trim());
  return Number.isFinite(value) ? value : null;
};

/** O Moodle manda "-" ou "" quando ainda não tem nota; aqui isso vira null. */
const cleanGrade = (raw?: string | null) => {
  const value = raw?.trim();
  return value && value !== '-' ? value : null;
};

/** Há algo de nota pra mostrar: média geral ou ao menos uma avaliação cadastrada. */
const hasGradeData = (grades?: MoodleSubjectGrades | null): grades is MoodleSubjectGrades =>
  Boolean(grades && (cleanGrade(grades.overviewGrade) || grades.items.length > 0));

const parseGrade = (raw?: string | null) => {
  if (!raw) return null;
  const value = parseFloat(raw.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
};

const riskText = {
  high: 'text-destructive',
  medium: 'text-yellow-600 dark:text-yellow-500',
  low: 'text-muted-foreground',
} as const;

const riskFill = {
  high: 'bg-destructive',
  medium: 'bg-yellow-500',
  low: 'bg-primary',
} as const;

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

export const SubjectDetails = () => {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useColorScheme();
  const subjects = useEnvironmentStore((state) => state.subjects);
  const subject = subjects?.find((s) => s.id === params.id);
  const { addAbsence } = useSubjectAbsence(params.id);
  const absenceSheetRef = useRef<BottomSheetModal>(null);
  const { show: showActionSheet } = useActionSheet();
  const announcementsSheetRef = useRef<AnnouncementsSheetHandle>(null);
  const [refreshing, setRefreshing] = useState(false);
  const toast = useToast();

  const { isAuthenticated } = useConvexAuth();
  const classroom = useQuery(
    api.classrooms.getClassroomSummary,
    subject && isAuthenticated ? { subjectCode: subject.code, previewLimit: 0 } : 'skip'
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
        message: 'O login do Moodle expirou. Conecte de novo nos Ajustes.',
        icon: 'alert-circle-outline',
      });
    } else if (after.lastSyncedAt === before) {
      // O sync engole erro de rede; se o horário não andou, nada chegou do Moodle.
      toast.show({
        message: 'Não deu pra falar com o Moodle agora. Tenta de novo daqui a pouco.',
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
                  accessibilityLabel="Atualizar do Moodle"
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
                    label: 'Atualizar do Moodle',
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

        <Animated.View layout={LinearTransition.duration(220)} className="mt-6 gap-8">
          <StatusCard subject={subject} refreshing={refreshing} />
          <AnnouncementsSection
            subject={subject}
            onOpen={(item) =>
              announcementsSheetRef.current?.open({ mode: 'item', item, fromList: false })
            }
          />
          <ActivitiesSection subject={subject} classroom={isAuthenticated ? classroom : null} />
          <GradesSection subject={subject} />
          <CommunitySection subject={subject} classroom={isAuthenticated ? classroom : null} />
          <AbsencesSection subject={subject} onAdd={() => absenceSheetRef.current?.present()} />
          <MaterialsSection subject={subject} />
        </Animated.View>
      </ScrollView>

      <AnnouncementsSheet ref={announcementsSheetRef} subject={subject} />

      <Sheet
        onAnimate={() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)}
        ref={absenceSheetRef}
        enableDynamicSizing>
        <AbsenceSheet
          onSubmit={(date, count) => addAbsence(date, count, true)}
          onClose={() => absenceSheetRef.current?.dismiss()}
        />
      </Sheet>
    </>
  );
};

/**
 * O resumo da matéria: faltas contra o limite e a nota contra o 6,0. É o que o
 * aluno abre a tela para saber, então vem antes de tudo e mostra um número só
 * por lado. O detalhe de cada um fica nas seções de Faltas e Notas.
 */
const StatusCard = ({ subject, refreshing }: { subject: Subject; refreshing: boolean }) => {
  const { t } = useTranslation();
  const { totalAbsences, maxAbsences, remainingAbsences, totalClasses, hasMoodleAttendance } =
    useSubjectAbsence(subject.id);
  const isConnected = useMoodleStore((s) => s.isConnected);
  const courseLink = useMoodleStore((s) => s.coursesBySubjectId[subject.id]);
  const lastSyncedAt = useMoodleStore((s) => s.lastSyncedAt);
  const storedGrades = useMoodleStore((s) => s.gradesBySubjectId[subject.id]);
  const tokenExpired = useMoodleStore((s) => s.tokenExpired);
  const grades = isConnected && courseLink && hasGradeData(storedGrades) ? storedGrades : null;

  const showAbsences = totalClasses > 0;
  if (!showAbsences && !grades) return null;

  // Acima de 25% de faltas a aprovação deixa de depender só da nota (e tem
  // professor que aprova mesmo assim), então o card não afirma "Aprovado".
  const overAbsenceLimit = showAbsences && totalAbsences > maxAbsences;
  const fromMoodle = hasMoodleAttendance || Boolean(grades);
  const synced = lastSyncedAt ? ` ${timeAgo(t, lastSyncedAt)}` : '';
  const footer = !fromMoodle
    ? t('subjectDetails.limitFooter', { total: totalClasses })
    : refreshing
      ? 'Atualizando do Moodle…'
      : tokenExpired
        ? `O login do Moodle expirou.${synced ? ` Última atualização${synced}.` : ''} Conecte de novo nos Ajustes.`
        : lastSyncedAt
          ? `Do Moodle, atualizado${synced}.`
          : 'Do Moodle.';

  return (
    <View>
      <View
        className="flex-row overflow-hidden rounded-xl bg-card"
        style={{ borderCurve: 'continuous' }}>
        {showAbsences ? (
          <AbsenceStat total={totalAbsences} max={maxAbsences} remaining={remainingAbsences} />
        ) : null}
        {showAbsences && grades ? <View className="my-4 w-px bg-border" /> : null}
        {grades ? <GradeStat grades={grades} overAbsenceLimit={overAbsenceLimit} /> : null}
      </View>
      <Text className="mt-2 px-4 text-[13px] leading-[18px] text-muted-foreground">{footer}</Text>
    </View>
  );
};

const Stat = ({
  label,
  figure,
  unit,
  meter,
  caption,
  captionClassName,
}: {
  label: string;
  figure: string;
  unit?: string;
  meter: React.ReactNode;
  caption: string;
  captionClassName?: string;
}) => (
  <View className="flex-1 px-4 pt-3.5 pb-4">
    <Text className="text-[13px] text-muted-foreground">{label}</Text>
    <Text className="mt-1 text-[30px] leading-9 font-medium" style={tabular}>
      {figure}
      {unit ? (
        <Text className="text-[17px] font-normal text-muted-foreground">{` ${unit}`}</Text>
      ) : null}
    </Text>
    <View className="mt-2.5">{meter}</View>
    <Text
      className={cn('mt-2 text-[13px] leading-[18px]', captionClassName ?? 'text-muted-foreground')}
      numberOfLines={1}>
      {caption}
    </Text>
  </View>
);

const AbsenceStat = ({
  total,
  max,
  remaining,
}: {
  total: number;
  max: number;
  remaining: number;
}) => {
  const risk = getAbsenceRisk(remaining, max);
  return (
    <Stat
      label="Faltas"
      figure={String(total)}
      unit={`de ${max}`}
      meter={
        <ProgressIndicator
          value={total}
          max={max}
          className="h-1 bg-foreground/10"
          indicatorClassName={total === 0 ? 'bg-transparent' : riskFill[risk]}
        />
      }
      caption={
        total > max
          ? `Passou ${total - max} do limite`
          : remaining === 0
            ? 'Chegou no limite'
            : remaining === 1
              ? 'Pode faltar mais 1'
              : `Pode faltar mais ${remaining}`
      }
      captionClassName={riskText[risk]}
    />
  );
};

const GradeStat = ({
  grades,
  overAbsenceLimit,
}: {
  grades: MoodleSubjectGrades;
  overAbsenceLimit: boolean;
}) => {
  const brand = useBrand();
  const sim = simulateMoodleGrades({ items: grades.items, groups: grades.groups ?? [] });
  const overview = cleanGrade(grades.overviewGrade);
  const value = parseGrade(grades.rawGrade) ?? parseGrade(overview);
  const graded = grades.items.filter((i) => i.graderaw !== null).length;

  // Nota boa com faltas acima do limite: fala só da nota, sem dizer se passou.
  const gradeOnly = overAbsenceLimit && grades.passed === true;
  const caption = grades.isFinal
    ? grades.passed === false
      ? 'Reprovado'
      : gradeOnly
        ? 'Nota suficiente'
        : grades.passed === true
          ? 'Aprovado'
          : 'Semestre fechado'
    : sim.alreadyPassed
      ? 'Já passou da média'
      : sim.impossible
        ? 'Não dá mais pra chegar no 6,0'
        : sim.neededOnRemaining !== null
          ? `Precisa de ${neededDecimal(sim.neededOnRemaining)} no resto`
          : graded === 0
            ? 'Nada lançado ainda'
            : `${graded} de ${grades.items.length} avaliações`;
  const captionClassName = grades.isFinal
    ? grades.passed === false
      ? 'text-destructive'
      : grades.passed === true && !gradeOnly
        ? 'text-green-600 dark:text-green-500'
        : undefined
    : sim.impossible
      ? 'text-destructive'
      : undefined;

  return (
    <Stat
      label={grades.isFinal ? 'Nota final' : 'Média parcial'}
      figure={overview ?? (value !== null ? decimal(value) : '—')}
      meter={
        <View className="h-1 rounded-full bg-foreground/10">
          <View
            className="h-full rounded-full"
            style={{
              width: `${Math.min(100, Math.max(0, (value ?? 0) * 10))}%`,
              backgroundColor: brand.fill,
            }}
          />
          <View
            className="absolute -top-1 h-3 w-0.5 rounded-full bg-foreground/50"
            style={{ left: gradePosition(PASSING_GRADE) }}
          />
        </View>
      }
      caption={caption}
      captionClassName={captionClassName}
    />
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
        accessibilityHint={expanded ? 'Esconde os detalhes' : 'Mostra professores e horários'}
        className="px-1 active:opacity-60">
        <Text className="text-[28px] leading-[34px] font-semibold">{subject.name}</Text>
        <View className="mt-1 flex-row items-center gap-1">
          {meta || hasDetails ? (
            <Text className="text-[15px] text-muted-foreground" style={tabular}>
              {meta || 'Detalhes'}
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
                subtitle={subject.professors.length > 1 ? 'Professores' : 'Professor'}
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
                title="Todos os avisos"
                value={String(announcements.length)}
                chevron
                onPress={onOpenAnnouncements}
              />
            ) : null}
            {courseLink ? (
              <Row
                key="moodle"
                title="Abrir no Moodle"
                tint
                chevron
                onPress={() => {
                  Haptics.selectionAsync();
                  Linking.openURL(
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
      message: 'Aviso marcado como lido',
      icon: 'checkmark-circle-outline',
      undo: () => markUnread(subject.id, item.id),
    });
  };

  const markAll = () => {
    const ids = unread.map((item) => item.id);
    markRead(subject.id, ids);
    toast.undoable({
      message: ids.length === 1 ? 'Aviso marcado como lido' : 'Avisos marcados como lidos',
      icon: 'checkmark-circle-outline',
      undo: () => ids.forEach((id) => markUnread(subject.id, id)),
    });
  };

  return (
    <View>
      <SectionHeader
        className="px-1"
        title="Avisos"
        detail={unread.length === 1 ? '1 novo' : `${unread.length} novos`}
        action={unread.length > 1 ? 'Marcar como lidos' : 'Marcar como lido'}
        onAction={markAll}
      />
      <Group>
        {visible.map((item, index) => (
          <SwipeableRow
            key={item.id}
            hintKey={index === 0 ? 'announcement-row-swipe' : undefined}
            trailing={[
              {
                label: 'Lido',
                icon: 'checkmark',
                color: brand.fill,
                onPress: () => markOne(item),
              },
            ]}>
            <Row
              title={item.title || 'Aviso sem título'}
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
            title={showAll ? 'Mostrar menos' : `Mostrar todos os ${unread.length}`}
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
                  Todos os avisos
                </Text>
              </Pressable>
            ) : null}
            <Text className="text-[20px] leading-6 font-semibold">
              {content.item.title || 'Aviso sem título'}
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
              {content.item.body || 'Sem conteúdo adicional.'}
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
                {readSet.has(content.item.id) ? 'Marcar como não lido' : 'Marcar como lido'}
              </Text>
            </Pressable>
          </View>
        ) : content?.mode === 'list' ? (
          <View>
            <Text className="mb-3 px-5 text-[20px] leading-6 font-semibold">Avisos</Text>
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
                      {item.title || 'Aviso sem título'}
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
  classroom,
}: {
  subject: Subject;
  classroom: ClassroomSummary | null | undefined;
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
    Linking.openURL(url).catch(() => {});
  };

  return (
    <View className="gap-8">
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
                  title={activity.title || 'Atividade sem título'}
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
              title={showAll ? 'Mostrar menos' : `Mostrar todas as ${entries.length}`}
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

      {classroom ? <ClassDeadlines subject={subject} /> : null}
    </View>
  );
};

/** "Moodle · Entregue": a origem em cinza e só o que pede ação ganha cor. */
const MoodleStatus = ({ status }: { status?: MoodleActivity['status'] }) => {
  const label =
    status === 'submitted'
      ? 'Entregue'
      : status === 'overdue'
        ? 'Atrasada'
        : status
          ? 'Pendente'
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
      name: group.name,
      weight: compactWeight(group.weightFormatted),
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
    name: item.itemname ?? 'Avaliação',
    weight: compactWeight(item.weightformatted),
    grade: item.gradeformatted && item.gradeformatted !== '-' ? item.gradeformatted : null,
    points: itemPoints(item),
    items: [],
  }));
};

const GradesSection = ({ subject }: { subject: Subject }) => {
  const isConnected = useMoodleStore((s) => s.isConnected);
  const courseLink = useMoodleStore((s) => s.coursesBySubjectId[subject.id]);
  const grades = useMoodleStore((s) => s.gradesBySubjectId[subject.id]);
  const { colors } = useColorScheme();
  const [open, setOpen] = useState<Record<string, boolean>>({});

  if (!isConnected || !courseLink || !hasGradeData(grades)) return null;

  const parts = toGradeParts(grades);
  const isFinal = Boolean(grades.isFinal);
  const sim = simulateMoodleGrades({ items: grades.items ?? [], groups: grades.groups ?? [] });

  const footer =
    parts.length === 0
      ? undefined
      : isFinal
        ? 'Notas do semestre fechadas no Moodle.'
        : sim.alreadyPassed
          ? 'Com o que já foi lançado, a média já fecha 6,0.'
          : sim.neededOnRemaining !== null && !sim.impossible
            ? `Precisa de ${neededDecimal(sim.neededOnRemaining)} nas avaliações que faltam pra fechar 6,0.`
            : undefined;

  const toggle = (key: string) => {
    Haptics.selectionAsync();
    setOpen((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const rows = parts.flatMap((part) => {
    const expandable = part.items.length > 0;
    const isOpen = Boolean(open[part.key]);
    const subtitle = [
      part.weight ? `Peso ${part.weight}` : null,
      part.points !== null ? `somou ${decimal(part.points)}` : null,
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
  });

  return (
    <View>
      <SectionHeader className="px-1" title="Notas" detail={isFinal ? 'fechadas' : undefined} />
      <Group footer={footer}>
        {parts.some((p) => p.points !== null) ? (
          <GradeComposition
            parts={parts}
            current={
              parseGrade(grades.rawGrade) ??
              parseGrade(cleanGrade(grades.overviewGrade)) ??
              sim.currentAverage
            }
            isFinal={isFinal}
          />
        ) : null}
        {rows.length > 0 ? (
          rows
        ) : (
          // Só a média geral, sem as avaliações separadas.
          <Row
            title={isFinal ? 'Nota final' : 'Média parcial'}
            value={cleanGrade(grades.overviewGrade)}
          />
        )}
      </Group>
    </View>
  );
};

/**
 * O momento da tela: uma régua de 0 a 10 com quanto cada parte somou na média,
 * na ordem da lista logo abaixo, a nota atual em cima e o corte de 5,75 embaixo
 * (a UFSC arredonda pra 6,0). Mostra de onde veio a nota sem conta.
 */
const GradeComposition = ({
  parts,
  current,
  isFinal,
}: {
  parts: GradePart[];
  current: number | null;
  isFinal: boolean;
}) => {
  const brand = useBrand();
  const segments = parts.filter((p) => (p.points ?? 0) > 0);
  const passing = current !== null && current >= PASSING_GRADE;

  return (
    <View className="px-4 pt-3 pb-3">
      {current !== null ? (
        <View className="mb-1 h-4">
          <View
            className="absolute w-16 items-center"
            // Centrado na ponta da barra, sem sair da régua nas pontas.
            style={{ left: gradePosition(Math.min(9.5, Math.max(0.5, current))), marginLeft: -32 }}>
            <Text
              className={cn(
                'text-[13px] leading-4 font-semibold',
                isFinal && !passing ? 'text-destructive' : 'text-foreground'
              )}
              style={tabular}
              numberOfLines={1}>
              {gradeLabel(current)}
            </Text>
          </View>
        </View>
      ) : null}
      <View className="h-6 justify-center">
        <View className="h-2.5 flex-row overflow-hidden rounded-full bg-foreground/10">
          {segments.map((part, index) => (
            <View
              key={part.key}
              className={cn('h-full', index > 0 && 'ml-0.5')}
              style={{
                width: `${Math.min(100, (part.points ?? 0) * 10)}%`,
                backgroundColor: brand.fill,
                opacity: 1 - (index % 2) * 0.28,
              }}
            />
          ))}
        </View>
        <View
          className="absolute top-0 h-6 w-0.5 rounded-full bg-foreground/60"
          style={{ left: gradePosition(PASSING_GRADE) }}
        />
      </View>
      <View className="mt-1 h-4">
        <Text
          className="absolute -ml-6 w-12 text-center text-[12px] leading-4 text-muted-foreground"
          style={[tabular, { left: gradePosition(PASSING_GRADE) }]}>
          {gradeLabel(PASSING_GRADE)}
        </Text>
      </View>
    </View>
  );
};

const GradeItemRow = ({ item }: { item: MoodleGradeItem }) => {
  const feedback = stripFeedbackHtml(item.feedback);
  const points = itemPoints(item);
  const meta = [
    item.weightformatted && item.weightformatted !== '-'
      ? `Peso ${compactWeight(item.weightformatted)}`
      : null,
    points !== null && points > 0 ? `somou ${decimal(points)}` : null,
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
          {item.itemname ?? 'Avaliação'}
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

const AbsencesSection = ({ subject, onAdd }: { subject: Subject; onAdd: () => void }) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const {
    removeAbsence,
    maxAbsences,
    absences,
    totalClasses,
    hasMoodleAttendance,
    moodleAttendance,
    officialAbsences,
  } = useSubjectAbsence(subject.id);

  const sorted = [...absences].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  const attendance = hasMoodleAttendance ? moodleAttendance : null;
  const footer = attendance
    ? [
        attendance.percentageCompleted !== null
          ? `Presença de ${decimal(attendance.percentageCompleted)}% nas aulas que já tiveram chamada.`
          : null,
        `O limite é 25% das ${totalClasses} aulas, ou ${maxAbsences} faltas.`,
      ]
        .filter(Boolean)
        .join(' ')
    : totalClasses > 0
      ? t('subjectDetails.limitFooter', { total: totalClasses })
      : 'Cadastre os horários da matéria pra saber o limite de faltas.';

  return (
    <View>
      <SectionHeader
        className="px-1"
        title={t('subjectDetails.absences')}
        action={t('subjectDetails.addAbsence')}
        onAction={onAdd}
      />
      <Group footer={footer}>
        {attendance ? (
          <Row
            title="Chamada do Moodle"
            subtitle={`${attendance.sessionsCompleted} de ${attendance.sessionsTotal} chamadas feitas`}
            value={officialAbsences === 1 ? '1 falta' : `${officialAbsences} faltas`}
          />
        ) : null}
        {!attendance && sorted.length === 0 ? <Row subtitle="Nenhuma falta registrada" /> : null}
        {sorted.map((entry) => (
          <Row
            key={entry.id}
            title={new Date(entry.date).toLocaleDateString(getDateLocale(), {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
            })}
            subtitle={attendance ? 'Ainda não aparece no Moodle' : undefined}
            value={t('common.classCount', { count: entry.count })}
            accessory={
              <Pressable
                accessibilityLabel={t('classCard.removeAbsence')}
                hitSlop={10}
                onPress={() => {
                  Haptics.selectionAsync();
                  removeAbsence(entry.id);
                }}
                className="active:opacity-50">
                <Ionicons name="close" size={18} color={colors.grey} />
              </Pressable>
            }
          />
        ))}
      </Group>
    </View>
  );
};

const MaterialsSection = ({ subject }: { subject: Subject }) => {
  const router = useRouter();
  const topics = useMoodleStore((s) => s.materialsBySubjectId[subject.id]);

  if (!topics || topics.length === 0) return null;

  const allItems = topics.flatMap((t) => t.items);
  if (allItems.length === 0) return null;

  const openAll = () =>
    router.push({ pathname: '/moodle-materials/[id]', params: { id: subject.id } });

  return (
    <View>
      <SectionHeader className="px-1" title="Materiais" />
      <Group>
        {allItems.slice(0, MATERIALS_PREVIEW).map((item) => (
          <Row
            key={item.id}
            title={item.name}
            subtitle={item.kind === 'file' ? 'Arquivo' : item.kind === 'url' ? 'Link' : 'Página'}
            chevron
            onPress={() => {
              Haptics.selectionAsync();
              Linking.openURL(item.url).catch(() => {});
            }}
          />
        ))}
        {allItems.length > MATERIALS_PREVIEW ? (
          <Row title={`Ver todos os ${allItems.length}`} tint chevron onPress={openAll} />
        ) : null}
      </Group>
    </View>
  );
};

const CommunitySection = ({
  subject,
  classroom,
}: {
  subject: Subject;
  classroom: ClassroomSummary | null | undefined;
}) => {
  const { t } = useTranslation();
  const router = useRouter();
  const { isAuthenticated } = useConvexAuth();
  const posts = useQuery(
    api.posts.listSubjectPreview,
    isAuthenticated ? { subjectCode: subject.code, limit: POSTS_PREVIEW } : 'skip'
  );
  const latest = posts ?? [];
  const otherCount = Math.max(0, (classroom?.classSize ?? 1) - 1);
  const openRoom = () => router.push({ pathname: '/room/[id]', params: { id: subject.id } });
  // Logado, mas a matéria não está na grade deste semestre (ou é antiga): sem sala.
  const noRoom = isAuthenticated && classroom === null;

  return (
    <View>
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
      <Group footer={noRoom && latest.length > 0 ? NO_ROOM_HINT : undefined}>
        {!isAuthenticated ? <Row subtitle={t('subjectRoom.notEnrolled')} /> : null}
        {noRoom && posts !== undefined && latest.length === 0 ? (
          <Row subtitle={NO_ROOM_HINT} />
        ) : null}
        {posts === undefined && isAuthenticated ? (
          <SkeletonPulse>
            {[0.72, 0.56].map((w, idx) => (
              <View key={idx} className={idx > 0 ? 'border-t border-border' : undefined}>
                <View className="px-4 py-3">
                  <Bar width={`${w * 100}%`} height={15} />
                  <Bar width={120} height={11} className="mt-2" />
                </View>
              </View>
            ))}
          </SkeletonPulse>
        ) : null}
        {!noRoom && latest.length === 0 && posts !== undefined ? (
          <Row subtitle={t('subjectRoom.emptySubtitle')} />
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
    </View>
  );
};

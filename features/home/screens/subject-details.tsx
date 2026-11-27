import { useEffect, useRef } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { BottomSheetModal } from '@gorhom/bottom-sheet';
import { useActionSheet } from '@/ui/action-sheet';
import { useToast } from '@/ui/toast';
import { SwipeableRow } from '@/ui/swipeable-row';
import { useConvexAuth, useQuery } from 'convex/react';
import { useTranslation } from 'react-i18next';

import { api } from '@/convex/_generated/api';
import { Text } from '@/ui/text';
import { Sheet } from '@/ui/bottom-sheet';
import { SectionHeader } from '@/ui/section-header';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { useColorScheme } from '@/utils/use-color-scheme';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { areClassesConsecutive, timeToMinutes } from '@/utils/time-mapping';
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
import { useSubjectAbsence } from '../hooks/use-subject-absence';
import { SkeletonBlock as Bar, SkeletonPulse } from '@/ui/skeleton';

const POSTS_PREVIEW = 3;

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
const sortItems = (items: CalendarItem[]) => {
  const now = Date.now();
  return [...items].sort((a, b) => {
    const aTime = new Date(a.date).getTime();
    const bTime = new Date(b.date).getTime();
    const aPast = aTime < now;
    const bPast = bTime < now;
    if (aPast !== bPast) return aPast ? 1 : -1;
    return aPast ? bTime - aTime : aTime - bTime;
  });
};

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

  const { isAuthenticated } = useConvexAuth();
  const classroom = useQuery(
    api.classrooms.getClassroomSummary,
    subject && isAuthenticated ? { subjectCode: subject.code, previewLimit: 0 } : 'skip'
  );

  const isFocused = useIsFocused();
  useEffect(() => {
    if (isFocused && subjects && !subject && router.canGoBack()) {
      router.back();
    }
  }, [isFocused, subjects, subject, router]);

  if (!subjects || !subject) return null;

  const handleEdit = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({ pathname: '/manage-subjects', params: { subjectId: subject.id } });
  };

  const weekdays = t('common.weekdaysFull', { returnObjects: true }) as string[];
  const blocks = mergeSchedule(subject.schedule);

  // Um destino por sala (centro + sala); com mais de um, o sistema pergunta qual.
  const places = blocks
    .filter((b) => b.center)
    .filter((b, i, all) => all.findIndex((o) => o.center === b.center && o.room === b.room) === i);
  const openPlace = (place: (typeof places)[number]) =>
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
            {
              type: 'button',
              label: t('subjectDetails.edit'),
              icon: { type: 'sfSymbol', name: 'pencil' },
              onPress: handleEdit,
              sharesBackground: false,
            },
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
          ],
        }}
      />
      <ScrollView
        className="flex-1 bg-background"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="px-4 pb-32 pt-2">
        <View className="px-1">
          <Text className="text-[28px] font-semibold leading-[34px]">{subject.name}</Text>
          <Text className="mt-1 text-[15px] text-muted-foreground">{meta}</Text>
          {subject.professors.length > 0 ? (
            <Text className="text-[15px] text-muted-foreground">
              {subject.professors.join(', ')}
            </Text>
          ) : null}
        </View>

        <View className="mt-6 gap-8">
          {blocks.length > 0 ? (
            <Group>
              {blocks.map((block) => (
                <Row
                  key={`${block.weekDay}-${block.startTime}`}
                  title={weekdays[block.weekDay]}
                  subtitle={[block.center, block.room].filter(Boolean).join(' ')}
                  value={`${block.startTime}–${block.endTime}`}
                />
              ))}
            </Group>
          ) : null}

          <AbsencesSection subject={subject} onAdd={() => absenceSheetRef.current?.present()} />
          <ActivitiesSection subject={subject} classroom={isAuthenticated ? classroom : null} />
          <CommunitySection subject={subject} classroom={isAuthenticated ? classroom : null} />
        </View>
      </ScrollView>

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

const AbsencesSection = ({ subject, onAdd }: { subject: Subject; onAdd: () => void }) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { removeAbsence, maxAbsences, absences, remainingAbsences, totalAbsences, totalClasses } =
    useSubjectAbsence(subject.id);
  const sorted = [...absences].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  return (
    <View>
      <SectionHeader
        className="px-1"
        title={t('subjectDetails.absences')}
        action={t('subjectDetails.addAbsence')}
        onAction={onAdd}
      />
      <Group
        footer={
          totalClasses > 0 ? t('subjectDetails.limitFooter', { total: totalClasses }) : undefined
        }>
        <Row
          title={t('subjectDetails.absencesOf', { count: totalAbsences, max: maxAbsences })}
          value={t('subjectDetails.remainingCount', { count: remainingAbsences })}
        />
        {sorted.map((entry) => (
          <Row
            key={entry.id}
            title={new Date(entry.date).toLocaleDateString(getDateLocale(), {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
            })}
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
  const { getItemsBySubject, removeItem, restoreItem } = useCalendar();
  const items = sortItems(getItemsBySubject(subject));

  const deleteItem = (item: CalendarItem) => {
    removeItem(item.id);
    toast.undoable({ message: t('calendarItemSheet.deleted'), undo: () => restoreItem(item) });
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
          {items.length === 0 ? (
            <Row subtitle={t('subjectDetails.noActivities')} />
          ) : (
            items.map((item, index) => (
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
                  subtitle={t(`calendarItemSheet.types.${item.type}`)}
                  value={shortDate(item.date)}
                  onPress={() =>
                    router.push({ pathname: '/calendar-item', params: { itemId: item.id } })
                  }
                />
              </SwipeableRow>
            ))
          )}
        </Group>
      </View>

      {classroom ? <ClassDeadlines subject={subject} /> : null}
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
      <Group footer={classroom === null ? t('subjectRoom.notEnrolled') : undefined}>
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
        {latest.length === 0 && posts !== undefined ? (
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
        <Row title={t('subjectRoom.seeAll')} tint onPress={openRoom} chevron />
      </Group>
    </View>
  );
};

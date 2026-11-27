import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Text } from '@/ui/text';
import { Group, Row } from '@/ui/grouped-list';
import { SectionHeader } from '@/ui/section-header';
import { useColorScheme } from '@/utils/use-color-scheme';
import { UserAvatar } from '@/features/profile/components/user-avatar';
import type { AttendanceSummary } from '../hooks/use-event-attendance';

const AVATAR_SIZE = 30;
const MAX_FACES = 4;

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** Rostos sobrepostos, com borda da cor do cartão para separar um do outro. */
const FaceStack = ({ people }: { people: AttendanceSummary['preview'] }) => {
  const { colors } = useColorScheme();
  return (
    <View className="flex-row">
      {people.slice(0, MAX_FACES).map((person, index) => (
        <View
          key={person._id}
          style={{
            marginLeft: index === 0 ? 0 : -10,
            borderRadius: AVATAR_SIZE,
            borderWidth: 2,
            borderColor: colors.card,
            zIndex: MAX_FACES - index,
          }}>
          <UserAvatar name={person.displayName} avatarUrl={person.avatarUrl} size={AVATAR_SIZE} />
        </View>
      ))}
    </View>
  );
};

/** "Quem vai": total, quantos do seu curso e alguns rostos; abre a lista completa. */
export const EventAttendance = ({
  eventId,
  summary,
  ended,
}: {
  eventId: string;
  summary: AttendanceSummary;
  ended: boolean;
}) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { total, sameCourse, course, preview } = summary;

  const title = t(ended ? 'attendance.titlePast' : 'attendance.title');
  if (total === 0) {
    return (
      <View>
        <SectionHeader className="px-1" title={title} />
        <Group>
          <Row subtitle={t(ended ? 'attendance.emptyPast' : 'attendance.empty')} />
        </Group>
      </View>
    );
  }

  if (summary.listRemoved) {
    return (
      <View>
        <SectionHeader className="px-1" title={title} />
        <Group>
          <Row
            title={t('attendance.wentCount', { count: total })}
            subtitle={t('attendance.listRemoved')}
          />
        </Group>
      </View>
    );
  }

  const countLabel = t(ended ? 'attendance.wentCount' : 'attendance.goingCount', {
    count: total,
  });
  const names = preview.slice(0, 2).map((p) => firstName(p.displayName));
  const rest = total - names.length;
  const subtitle =
    course && sameCourse > 0
      ? t('attendance.fromCourse', { count: sameCourse, course })
      : names.length > 0
        ? rest > 0
          ? t('attendance.namesAndMore', { names: names.join(', '), count: rest })
          : names.join(t('attendance.and'))
        : null;

  return (
    <View>
      <SectionHeader className="px-1" title={title} />
      <Group>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[countLabel, subtitle].filter(Boolean).join(', ')}
          onPress={() =>
            router.push({ pathname: '/event-attendees/[id]', params: { id: eventId } })
          }
          className="min-h-11 flex-row items-center gap-3 px-4 py-3 active:bg-foreground/5">
          {preview.length > 0 ? <FaceStack people={preview} /> : null}
          <View className="flex-1">
            <Text className="text-[17px] leading-[22px]" numberOfLines={1}>
              {countLabel}
            </Text>
            {subtitle ? (
              <Text
                className="mt-0.5 text-[15px] leading-5 text-muted-foreground"
                numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.grey3} />
        </Pressable>
      </Group>
    </View>
  );
};

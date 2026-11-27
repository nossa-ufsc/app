import { MonthButton } from '@/features/calendar/components/month-buton';
import { useCalendarState } from '@/features/calendar/hooks/use-calendar-state';
import { useAgendaModeStore } from '@/features/calendar/hooks/use-agenda-mode';
import { getSettingsHeaderItems, HeaderButton } from '@/ui/header-button';
import { getHeaderTitleItems, HeaderTitle } from '@/ui/header-title';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useStackAnimation } from '@/utils/reduce-motion';
import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';

export default function CalendarLayout() {
  const { colors } = useColorScheme();
  const animation = useStackAnimation('default');
  const { t } = useTranslation();
  const months = t('common.months', { returnObjects: true }) as string[];
  const { currentDate, isExpanded, setIsExpanded } = useCalendarState();
  const mode = useAgendaModeStore((state) => state.mode);
  const toggleMode = useAgendaModeStore((state) => state.toggle);
  const isCalendar = mode === 'calendar';
  const toggleLabel = isCalendar ? t('agenda.showSchedule') : t('agenda.showCalendar');

  const onToggle = () => {
    Haptics.selectionAsync();
    toggleMode();
  };

  return (
    <Stack screenOptions={{ ...SCREEN_OPTIONS, animation }}>
      <Stack.Screen
        name="calendar"
        options={{
          headerRight: () => (
            <View className="flex-row items-center gap-2">
              {isCalendar ? <MonthButton /> : null}
              <Pressable
                accessibilityLabel={toggleLabel}
                hitSlop={8}
                onPress={onToggle}
                className="px-1 active:opacity-50">
                <Ionicons
                  name={isCalendar ? 'list-outline' : 'calendar-outline'}
                  size={22}
                  color={colors.primary}
                />
              </Pressable>
              <HeaderButton onPress={() => router.push('/modal')} />
            </View>
          ),
          unstable_headerRightItems: () => [
            ...(isCalendar
              ? [
                  {
                    type: 'button' as const,
                    label: months[currentDate.getMonth()],
                    onPress: () => setIsExpanded(!isExpanded),
                    sharesBackground: false,
                  },
                ]
              : []),
            {
              type: 'button' as const,
              label: toggleLabel,
              icon: {
                type: 'sfSymbol' as const,
                name: isCalendar ? ('list.bullet' as const) : ('calendar' as const),
              },
              onPress: onToggle,
              sharesBackground: false,
            },
            ...getSettingsHeaderItems(() => router.push('/modal')),
          ],
          headerLeft: () => <HeaderTitle title={t('tabs.calendar')} />,
          unstable_headerLeftItems: () => getHeaderTitleItems(t('tabs.calendar')),
          title: '',
          headerStyle: { backgroundColor: colors.background },
        }}
      />
    </Stack>
  );
}

const SCREEN_OPTIONS = {
  headerShadowVisible: false,
} as const;

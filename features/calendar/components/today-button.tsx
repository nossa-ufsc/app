import { Platform, Pressable } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { withUniwind } from 'uniwind';
import * as Haptics from 'expo-haptics';
import { Text } from '@/ui/text';
import { useCalendarState } from '../hooks/use-calendar-state';

const StyledSafeAreaView = withUniwind(SafeAreaView);
const isAndroid = Platform.OS === 'android';

/** Segunda-feira da semana de `date`, como chave. */
const weekKey = (date: Date) => {
  const monday = new Date(date);
  monday.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return monday.toDateString();
};

/**
 * Atalho de volta para hoje, no canto oposto ao "+". Só aparece quando hoje saiu da
 * tela: fora da semana (fechado) ou do mês (aberto).
 */
export const TodayButton = () => {
  const { t } = useTranslation();
  const isExpanded = useCalendarState((state) => state.isExpanded);
  const currentDate = useCalendarState((state) => state.currentDate);
  const selectedDay = useCalendarState((state) => state.selectedDay);
  const goToToday = useCalendarState((state) => state.goToToday);

  const today = new Date();
  const isTodayVisible = isExpanded
    ? currentDate.getFullYear() === today.getFullYear() &&
      currentDate.getMonth() === today.getMonth()
    : weekKey(selectedDay) === weekKey(today);

  if (isTodayVisible) return null;

  return (
    // Mesma ancoragem do Fab: um overlay de tela cheia trava o scroll no Android.
    <StyledSafeAreaView
      edges={isAndroid ? [] : ['bottom']}
      pointerEvents="box-none"
      className="absolute bottom-0 left-0">
      <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)}>
        <Pressable
          onPress={() => {
            Haptics.selectionAsync();
            goToToday();
          }}
          accessibilityRole="button"
          accessibilityLabel={t('calendar.goToToday')}
          className="mb-8 ml-6 h-10 items-center justify-center rounded-full border border-gray-200 bg-card px-4 shadow-sm active:opacity-70 dark:border-gray-800">
          <Text variant="subhead" className="font-semibold text-primary">
            {t('calendar.today')}
          </Text>
        </Pressable>
      </Animated.View>
    </StyledSafeAreaView>
  );
};

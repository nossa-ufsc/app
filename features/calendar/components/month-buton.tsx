import { useMemo } from 'react';
import { Pressable } from 'react-native';
import { Text } from '@/ui/text';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';
import { useCalendarState } from '@/features/calendar/hooks/use-calendar-state';
import { useColorScheme } from '@/utils/use-color-scheme';

/** Mês no cabeçalho da agenda: abre a escolha de mês e ano. */
export const MonthButton = () => {
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const months = useMemo(() => t('common.months', { returnObjects: true }) as string[], [t]);
  const monthIndex = useCalendarState((state) => state.currentDate.getMonth());
  const year = useCalendarState((state) => state.currentDate.getFullYear());
  const setMonthPickerOpen = useCalendarState((state) => state.setMonthPickerOpen);
  // O ano só aparece fora do ano atual.
  const label =
    year === new Date().getFullYear() ? months[monthIndex] : `${months[monthIndex]} ${year}`;

  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync();
        setMonthPickerOpen(true);
      }}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${t('calendar.chooseMonth')}`}
      hitSlop={10}
      className="mr-1 flex-row items-center gap-1 active:opacity-50">
      <Text className="text-[17px] font-medium">{label}</Text>
      <Ionicons name="chevron-down" size={14} color={colors.grey} />
    </Pressable>
  );
};

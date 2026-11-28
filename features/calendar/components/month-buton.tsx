import { useMemo } from 'react';
import { TouchableOpacity } from 'react-native';
import { Text } from '@/ui/text';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';
import { useCalendarState } from '@/features/calendar/hooks/use-calendar-state';
import { useColorScheme } from '@/utils/use-color-scheme';

/** Botão do mês no cabeçalho (fora do iOS 26): abre a escolha de mês e ano. */
export const MonthButton = () => {
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const months = useMemo(() => t('common.months', { returnObjects: true }) as string[], [t]);
  const monthIndex = useCalendarState((state) => state.currentDate.getMonth());
  const year = useCalendarState((state) => state.currentDate.getFullYear());
  const setMonthPickerOpen = useCalendarState((state) => state.setMonthPickerOpen);
  const label =
    year === new Date().getFullYear() ? months[monthIndex] : `${months[monthIndex]} ${year}`;

  return (
    <TouchableOpacity
      onPress={() => {
        Haptics.selectionAsync();
        setMonthPickerOpen(true);
      }}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${t('calendar.chooseMonth')}`}
      hitSlop={8}
      className="flex-row items-center gap-1 px-2">
      <Text variant="title3">{label}</Text>
      <Ionicons name="chevron-down" size={16} color={colors.grey2} />
    </TouchableOpacity>
  );
};

import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { BottomSheetModal, BottomSheetView } from '@gorhom/bottom-sheet';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';
import { Sheet } from '@/ui/bottom-sheet';
import { Text } from '@/ui/text';
import { Button } from '@/ui/button';
import { cn } from '@/utils/cn';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useCalendarState } from '../hooks/use-calendar-state';

/** Escolha rápida de mês e ano. Abre pelo botão do mês no cabeçalho da agenda. */
export const MonthPickerSheet = () => {
  const ref = useRef<BottomSheetModal>(null);
  const isOpen = useCalendarState((state) => state.isMonthPickerOpen);
  const setOpen = useCalendarState((state) => state.setMonthPickerOpen);

  useEffect(() => {
    if (isOpen) ref.current?.present();
    else ref.current?.dismiss();
  }, [isOpen]);

  return (
    <Sheet ref={ref} enableDynamicSizing onDismiss={() => setOpen(false)}>
      <MonthPickerContent />
    </Sheet>
  );
};

const MonthPickerContent = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { bottom } = useSafeAreaInsets();
  const months = useMemo(() => t('common.months', { returnObjects: true }) as string[], [t]);
  const currentDate = useCalendarState((state) => state.currentDate);
  const jumpToMonth = useCalendarState((state) => state.jumpToMonth);
  const goToToday = useCalendarState((state) => state.goToToday);
  const setOpen = useCalendarState((state) => state.setMonthPickerOpen);

  const today = new Date();
  const [year, setYear] = useState(currentDate.getFullYear());

  const changeYear = (step: number) => {
    Haptics.selectionAsync();
    setYear((y) => y + step);
  };

  const pick = (month: number) => {
    Haptics.selectionAsync();
    jumpToMonth(year, month);
    setOpen(false);
  };

  return (
    <BottomSheetView style={{ paddingBottom: bottom + 12, paddingHorizontal: 20, paddingTop: 4 }}>
      <View className="mb-3 flex-row items-center justify-between">
        <Pressable
          onPress={() => changeYear(-1)}
          accessibilityRole="button"
          accessibilityLabel={t('calendar.prevYear')}
          hitSlop={8}
          className="h-10 w-10 items-center justify-center rounded-full active:bg-primary/10">
          <Ionicons name="chevron-back" size={22} color={colors.primary} />
        </Pressable>
        <Text variant="title3" accessibilityRole="header">
          {year}
        </Text>
        <Pressable
          onPress={() => changeYear(1)}
          accessibilityRole="button"
          accessibilityLabel={t('calendar.nextYear')}
          hitSlop={8}
          className="h-10 w-10 items-center justify-center rounded-full active:bg-primary/10">
          <Ionicons name="chevron-forward" size={22} color={colors.primary} />
        </Pressable>
      </View>

      <Animated.View key={year} entering={FadeIn.duration(160)} className="flex-row flex-wrap">
        {months.map((name, index) => {
          const isShown = year === currentDate.getFullYear() && index === currentDate.getMonth();
          const isThisMonth = year === today.getFullYear() && index === today.getMonth();
          return (
            <View key={name} className="w-1/3 p-1">
              <Pressable
                onPress={() => pick(index)}
                accessibilityRole="button"
                accessibilityLabel={`${name} ${year}`}
                accessibilityState={{ selected: isShown }}
                className={cn(
                  'h-12 items-center justify-center rounded-xl',
                  isShown ? 'bg-primary' : 'active:bg-primary/10'
                )}>
                <Text
                  variant="callout"
                  className={cn(
                    isShown
                      ? 'font-semibold text-white'
                      : isThisMonth
                        ? 'font-semibold text-primary'
                        : 'text-foreground'
                  )}>
                  {name.slice(0, 3)}
                </Text>
              </Pressable>
            </View>
          );
        })}
      </Animated.View>

      <Button
        variant="tonal"
        size="lg"
        className="mt-4"
        onPress={() => {
          Haptics.selectionAsync();
          goToToday();
          setOpen(false);
        }}>
        {t('calendar.goToToday')}
      </Button>
    </BottomSheetView>
  );
};

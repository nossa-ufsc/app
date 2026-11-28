import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { Text } from '@/ui/text';
import { cn } from '@/utils/cn';
import Animated, {
  cancelAnimation,
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { getMonthAnchor, useCalendarState } from '@/features/calendar/hooks/use-calendar-state';
import { DayDots, useDayDotColors } from '@/features/calendar/components/day-dots';

/** Altura de cada semana da grade (o círculo do dia tem 40). */
const ROW_HEIGHT = 50;
const EXPAND_TIMING = { duration: 280, easing: Easing.out(Easing.cubic) };
const SNAP_BACK = { damping: 22, stiffness: 260 };
/** Distância ou velocidade que conta como "passar de página" no swipe horizontal. */
const SWIPE_DISTANCE = 56;
const SWIPE_VELOCITY = 600;
/** Velocidade vertical que decide abrir/fechar mesmo sem chegar na metade. */
const FLING_VELOCITY = 450;

type Direction = 'next' | 'prev';

/** Semanas (segunda a domingo) que cobrem o mês, já com os dias dos meses vizinhos. */
const buildMonthWeeks = (year: number, month: number): Date[][] => {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const totalDays = new Date(year, month + 1, 0).getDate();
  const rows = Math.ceil((offset + totalDays) / 7);
  return Array.from({ length: rows }, (_, row) =>
    Array.from({ length: 7 }, (_, col) => new Date(year, month, 1 - offset + row * 7 + col))
  );
};

/** Data tocada com a hora de agora, como o resto da agenda espera. */
const withCurrentTime = (date: Date) => {
  const now = new Date();
  const d = new Date(date);
  d.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds());
  return d;
};

interface MonthSelectorProps {
  selectedDay: Date;
  onSelectDay: (day: Date) => void;
  testID?: string;
  className?: string;
}

/**
 * Semana que vira mês: a grade do mês inteiro fica montada e, fechada, mostra só a linha
 * da semana atual. Puxar para baixo abre acompanhando o dedo; para os lados troca a
 * semana (fechado) ou o mês (aberto).
 */
export const MonthSelector = ({
  selectedDay,
  onSelectDay,
  testID,
  className,
}: MonthSelectorProps) => {
  const { t } = useTranslation();
  const weekdayLetters = useMemo(
    () => t('common.weekdayLetters', { returnObjects: true }) as string[],
    [t]
  );
  const isExpanded = useCalendarState((state) => state.isExpanded);
  const setIsExpanded = useCalendarState((state) => state.setIsExpanded);
  const currentDate = useCalendarState((state) => state.currentDate);
  const setCurrentDate = useCalendarState((state) => state.setCurrentDate);
  const setDayAndCurrent = useCalendarState((state) => state.setDayAndCurrent);

  const { width } = useWindowDimensions();

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const currentKey = currentDate.toDateString();
  const weeks = useMemo(() => buildMonthWeeks(year, month), [year, month]);
  const weekRow = useMemo(
    () =>
      Math.max(
        0,
        weeks.findIndex((week) => week.some((d) => d.toDateString() === currentKey))
      ),
    [weeks, currentKey]
  );

  // 0 = só a semana, 1 = mês inteiro. `target` evita reanimar o que o gesto já levou.
  const progress = useSharedValue(isExpanded ? 1 : 0);
  const target = useSharedValue(isExpanded ? 1 : 0);
  const extraRows = useSharedValue(weeks.length - 1);
  const startProgress = useSharedValue(0);
  const axis = useSharedValue<0 | 1 | 2>(0);
  const translateX = useSharedValue(0);
  const pageOpacity = useSharedValue(1);
  const pendingEnter = useRef<Direction | null>(null);
  const isFirstExpandEffect = useRef(true);

  useEffect(() => {
    const next = isExpanded ? 1 : 0;
    if (target.value !== next) {
      target.value = next;
      progress.value = withTiming(next, EXPAND_TIMING);
    }
    if (isFirstExpandEffect.current) {
      isFirstExpandEffect.current = false;
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [isExpanded, progress, target]);

  useEffect(() => {
    extraRows.value = withTiming(weeks.length - 1, { duration: 200 });
  }, [weeks.length, extraRows]);

  // A página nova só entra depois de renderizada, para não piscar a antiga do outro lado.
  useEffect(() => {
    const dir = pendingEnter.current;
    if (!dir) return;
    pendingEnter.current = null;
    translateX.value = (dir === 'next' ? 1 : -1) * width * 0.25;
    translateX.value = withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) });
    pageOpacity.value = withTiming(1, { duration: 180 });
  }, [currentKey, width, translateX, pageOpacity]);

  const turnPage = useCallback(
    (dir: Direction, expanded: boolean) => {
      const step = dir === 'next' ? 1 : -1;
      pendingEnter.current = dir;
      if (expanded) {
        const first = new Date(year, month + step, 1);
        setDayAndCurrent(getMonthAnchor(first.getFullYear(), first.getMonth()));
      } else {
        const next = new Date(selectedDay);
        next.setDate(next.getDate() + step * 7);
        setDayAndCurrent(next);
      }
      Haptics.selectionAsync();
    },
    [year, month, selectedDay, setDayAndCurrent]
  );

  const gesture = Gesture.Pan()
    .activeOffsetX([-12, 12])
    .activeOffsetY([-12, 12])
    .onStart(() => {
      axis.value = 0;
      cancelAnimation(progress);
      startProgress.value = progress.value;
    })
    .onUpdate((event) => {
      if (axis.value === 0) {
        axis.value = Math.abs(event.translationX) > Math.abs(event.translationY) ? 1 : 2;
      }
      if (axis.value === 2) {
        const range = Math.max(extraRows.value, 1) * ROW_HEIGHT;
        const next = startProgress.value + event.translationY / range;
        progress.value = Math.min(1, Math.max(0, next));
      } else {
        translateX.value = event.translationX;
      }
    })
    .onEnd((event) => {
      if (axis.value === 2) {
        const next =
          event.velocityY > FLING_VELOCITY
            ? 1
            : event.velocityY < -FLING_VELOCITY
              ? 0
              : progress.value > 0.5
                ? 1
                : 0;
        target.value = next;
        progress.value = withTiming(next, EXPAND_TIMING);
        if ((next === 1) !== isExpanded) runOnJS(setIsExpanded)(next === 1);
        return;
      }

      const dir: Direction | null =
        event.translationX < -SWIPE_DISTANCE || event.velocityX < -SWIPE_VELOCITY
          ? 'next'
          : event.translationX > SWIPE_DISTANCE || event.velocityX > SWIPE_VELOCITY
            ? 'prev'
            : null;
      if (!dir) {
        translateX.value = withSpring(0, SNAP_BACK);
        return;
      }
      const exit = (dir === 'next' ? -1 : 1) * width * 0.6;
      pageOpacity.value = withTiming(0, { duration: 120 });
      translateX.value = withTiming(exit, { duration: 120 }, (finished) => {
        if (finished) runOnJS(turnPage)(dir, isExpanded);
      });
    });

  const viewportStyle = useAnimatedStyle(() => ({
    height: ROW_HEIGHT * (1 + progress.value * extraRows.value),
  }));

  // Fechado, sobe a grade até a semana atual ficar na janela.
  const gridStyle = useAnimatedStyle(
    () => ({
      transform: [
        { translateX: translateX.value },
        { translateY: -(1 - progress.value) * weekRow * ROW_HEIGHT },
      ],
      opacity: pageOpacity.value,
    }),
    [weekRow]
  );

  // Dias de outros meses só esmaecem com o mês aberto; na semana, valem como qualquer dia.
  const outsideStyle = useAnimatedStyle(() => ({
    opacity: 1 - 0.7 * progress.value,
  }));

  const handleStyle = useAnimatedStyle(() => ({
    width: 32 + 8 * progress.value,
  }));

  const allDates = useMemo(() => weeks.flat(), [weeks]);
  const dotColorsFor = useDayDotColors(allDates);
  const todayKey = new Date().toDateString();
  const selectedKey = selectedDay.toDateString();
  const selectedWeekday = (selectedDay.getDay() + 6) % 7;

  const handleDayPress = useCallback(
    (date: Date, isOutside: boolean) => {
      const day = withCurrentTime(date);
      onSelectDay(day);
      // Aberto, tocar num dia do mês vizinho leva para aquele mês.
      if (isExpanded && isOutside) setCurrentDate(day);
    },
    [onSelectDay, isExpanded, setCurrentDate]
  );

  return (
    <View
      className={cn('w-full border-b border-gray-300 dark:border-gray-800', className)}
      testID={testID}>
      <GestureDetector gesture={gesture}>
        <View collapsable={false}>
          <View className="w-full flex-row pt-2 pb-1">
            {weekdayLetters.map((letter, index) => (
              <View key={index} className="flex-1 items-center">
                <Text
                  className={cn(
                    'text-xs',
                    !isExpanded && index === selectedWeekday
                      ? 'font-semibold text-primary'
                      : 'text-muted-foreground'
                  )}>
                  {letter}
                </Text>
              </View>
            ))}
          </View>

          <Animated.View className="w-full overflow-hidden" style={viewportStyle}>
            <Animated.View style={gridStyle}>
              {weeks.map((week) => (
                <View
                  key={week[0].toDateString()}
                  className="flex-row"
                  style={{ height: ROW_HEIGHT }}>
                  {week.map((date) => {
                    const key = date.toDateString();
                    return (
                      <DayCell
                        key={key}
                        date={date}
                        isOutside={date.getMonth() !== month}
                        isToday={key === todayKey}
                        isSelected={key === selectedKey}
                        dotColors={dotColorsFor(date)}
                        outsideStyle={outsideStyle}
                        onPress={handleDayPress}
                        testID={testID ? `${testID}-day-${date.getDate()}` : undefined}
                      />
                    );
                  })}
                </View>
              ))}
            </Animated.View>
          </Animated.View>

          <Pressable
            onPress={() => setIsExpanded(!isExpanded)}
            accessibilityRole="button"
            accessibilityLabel={t('calendar.toggleMonth')}
            accessibilityState={{ expanded: isExpanded }}
            hitSlop={{ top: 4, bottom: 8, left: 40, right: 40 }}
            className="h-5 items-center justify-center">
            <Animated.View
              className="h-[5px] rounded-full bg-gray-300 dark:bg-gray-700"
              style={handleStyle}
            />
          </Pressable>
        </View>
      </GestureDetector>
    </View>
  );
};

interface DayCellProps {
  date: Date;
  isOutside: boolean;
  isToday: boolean;
  isSelected: boolean;
  dotColors: string[];
  outsideStyle: ReturnType<typeof useAnimatedStyle>;
  onPress: (date: Date, isOutside: boolean) => void;
  testID?: string;
}

const DayCell = memo(
  ({
    date,
    isOutside,
    isToday,
    isSelected,
    dotColors,
    outsideStyle,
    onPress,
    testID,
  }: DayCellProps) => (
    <Pressable
      onPress={() => onPress(date, isOutside)}
      className="flex-1 items-center justify-center"
      testID={testID}>
      <Animated.View
        style={isOutside && !isSelected ? outsideStyle : undefined}
        className={cn(
          'h-10 w-10 items-center justify-center overflow-hidden rounded-full',
          isSelected && 'bg-primary'
        )}>
        <Text
          className={cn(
            'text-xl font-semibold',
            isSelected ? 'text-white' : isToday ? 'text-primary' : 'text-foreground'
          )}>
          {date.getDate()}
        </Text>
        <DayDots colors={dotColors} isSelected={isSelected} />
      </Animated.View>
    </Pressable>
  )
);
DayCell.displayName = 'DayCell';

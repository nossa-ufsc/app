import { useEffect } from 'react';
import { Pressable, View } from 'react-native';
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { cn } from '@/utils/cn';
import { isReduceMotionEnabled } from '@/utils/reduce-motion';
import { useColorScheme } from '@/utils/use-color-scheme';

const EASING = Easing.bezier(0.22, 1, 0.36, 1);
const DURATION = 240;

export interface TextTabOption<T extends string> {
  value: T;
  label: string;
}

interface TextTabsProps<T extends string> {
  options: TextTabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  accessibilityLabel?: string;
}

const TabLabel = ({
  label,
  index,
  progress,
  activeColor,
  idleColor,
}: {
  label: string;
  index: number;
  progress: SharedValue<number>;
  activeColor: string;
  idleColor: string;
}) => {
  // Só a cor muda: o peso é o mesmo nos dois estados, então a largura não mexe e nada pula.
  const style = useAnimatedStyle(() => ({
    color: interpolateColor(
      progress.value,
      [index - 1, index, index + 1],
      [idleColor, activeColor, idleColor]
    ),
  }));
  return (
    <Animated.Text
      numberOfLines={1}
      allowFontScaling={false}
      className="text-[17px] font-semibold"
      style={style}>
      {label}
    </Animated.Text>
  );
};

/** Abas só de texto: a escolhida fica na cor do texto e as outras apagadas, com a cor em transição. */
export const TextTabs = <T extends string>({
  options,
  value,
  onChange,
  className,
  accessibilityLabel,
}: TextTabsProps<T>) => {
  const { colors } = useColorScheme();
  const activeIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const progress = useSharedValue(activeIndex);
  useEffect(() => {
    if (isReduceMotionEnabled()) {
      progress.value = activeIndex;
      return;
    }
    progress.value = withTiming(activeIndex, { duration: DURATION, easing: EASING });
  }, [activeIndex, progress]);

  return (
    <View
      className={cn('flex-row items-center gap-5', className)}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}>
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            hitSlop={{ top: 8, bottom: 8, left: 10, right: 10 }}
            onPress={() => {
              if (selected) return;
              Haptics.selectionAsync();
              onChange(option.value);
            }}
            className="h-9 shrink justify-center">
            <TabLabel
              label={option.label}
              index={index}
              progress={progress}
              activeColor={colors.foreground}
              idleColor={colors.grey}
            />
          </Pressable>
        );
      })}
    </View>
  );
};

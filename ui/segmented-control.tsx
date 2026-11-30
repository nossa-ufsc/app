import { useEffect } from 'react';
import { Pressable, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { Text } from '@/ui/text';
import { cn } from '@/utils/cn';
import { isReduceMotionEnabled } from '@/utils/reduce-motion';

const PADDING = 4;
const INDICATOR_EASING = Easing.bezier(0.22, 1, 0.36, 1);

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  accessibilityLabel?: string;
}

export const SegmentedControl = <T extends string>({
  options,
  value,
  onChange,
  className,
  accessibilityLabel,
}: SegmentedControlProps<T>) => {
  const activeIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const count = options.length;
  const containerWidth = useSharedValue(0);
  const progress = useSharedValue(activeIndex);

  useEffect(() => {
    if (isReduceMotionEnabled()) {
      progress.value = activeIndex;
      return;
    }
    progress.value = withTiming(activeIndex, { duration: 240, easing: INDICATOR_EASING });
  }, [activeIndex, progress]);

  const indicatorStyle = useAnimatedStyle(() => {
    const inner = Math.max(0, containerWidth.value - PADDING * 2);
    const segmentWidth = count > 0 ? inner / count : 0;
    return {
      width: segmentWidth,
      opacity: segmentWidth > 0 ? 1 : 0,
      transform: [{ translateX: progress.value * segmentWidth }],
    };
  }, [count]);

  return (
    <View
      onLayout={(event) => {
        containerWidth.value = event.nativeEvent.layout.width;
      }}
      className={cn('relative flex-row rounded-full bg-gray-500/10 p-1', className)}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}>
      <Animated.View
        pointerEvents="none"
        style={[
          indicatorStyle,
          { position: 'absolute', top: PADDING, bottom: PADDING, left: PADDING },
        ]}
        className="rounded-full bg-card dark:bg-gray-500/25"
      />
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => {
              if (selected) return;
              Haptics.selectionAsync();
              onChange(option.value);
            }}
            className="flex-1 items-center justify-center rounded-full px-3 py-1.5">
            <Text
              variant="subhead"
              className={cn('font-medium', selected ? 'text-foreground' : 'text-muted-foreground')}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
};

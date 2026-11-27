import { useEffect, type ReactNode } from 'react';
import { View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { useReduceMotion } from '@/utils/reduce-motion';

/**
 * Esqueletos de carregamento. `SkeletonPulse` pulsa o grupo inteiro de uma vez
 * (um bloco respirando, não várias barras fora de fase) e `SkeletonBlock` é a
 * forma neutra que ocupa o lugar do conteúdo real, no mesmo tamanho.
 */
export const SkeletonPulse = ({
  children,
  className,
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: StyleProp<ViewStyle>;
}) => {
  const { t } = useTranslation();
  const reduceMotion = useReduceMotion();
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(opacity);
      opacity.value = 1;
      return;
    }
    opacity.value = withRepeat(
      withTiming(0.45, { duration: 900, easing: Easing.inOut(Easing.ease) }),
      -1,
      true
    );
    return () => cancelAnimation(opacity);
  }, [opacity, reduceMotion]);

  const pulse = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Animated.View
      className={className}
      style={[style, pulse]}
      accessible
      accessibilityLabel={t('common.loading')}
      accessibilityState={{ busy: true }}>
      {children}
    </Animated.View>
  );
};

export const SkeletonBlock = ({
  width,
  height = 12,
  radius = 6,
  className,
}: {
  width: DimensionValue;
  height?: number;
  radius?: number;
  className?: string;
}) => (
  <View
    className={`bg-foreground/10 ${className ?? ''}`}
    style={{ width, height, borderRadius: radius, borderCurve: 'continuous' }}
  />
);

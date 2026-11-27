import { useEffect, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  Extrapolation,
  type SharedValue,
} from 'react-native-reanimated';

import { Text } from './preview-text';
import { cn } from '@/utils/cn';
import { useReduceMotion } from '@/utils/reduce-motion';

/**
 * Peças comuns das cenas do onboarding. Cada cena recebe `progress` (0 → 1),
 * que anda quando a página fica ativa e volta a 0 quando ela sai da tela; os
 * elementos se revelam em fatias desse intervalo, então a cena "se monta" toda
 * vez que o aluno chega nela, inclusive voltando.
 */

export const SCENE_DURATION = 1600;
export const tabular = { fontVariant: ['tabular-nums'] as const };

export const useSceneProgress = (active: boolean) => {
  const progress = useSharedValue(0);
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    cancelAnimation(progress);
    if (active) {
      progress.value = reduceMotion
        ? 1
        : withTiming(1, { duration: SCENE_DURATION, easing: Easing.linear });
    } else {
      // Zera só depois que a página saiu de vista, para não "desmontar" no meio do gesto.
      progress.value = withDelay(450, withTiming(0, { duration: 0 }));
    }
  }, [active, progress, reduceMotion]);

  return progress;
};

/** Fatia [start, end] do progresso da cena, normalizada para 0 → 1 com easing. */
export const segment = (p: number, start: number, end: number) => {
  'worklet';
  const t = interpolate(p, [start, end], [0, 1], Extrapolation.CLAMP);
  // easeOutCubic
  return 1 - Math.pow(1 - t, 3);
};

type RevealProps = {
  progress: SharedValue<number>;
  /** Início da fatia (0–1). */
  at: number;
  /** Duração da fatia (0–1). */
  span?: number;
  from?: 'below' | 'left' | 'right' | 'scale' | 'none';
  distance?: number;
  style?: StyleProp<ViewStyle>;
  className?: string;
  children?: ReactNode;
};

export const Reveal = ({
  progress,
  at,
  span = 0.25,
  from = 'below',
  distance = 14,
  style,
  className,
  children,
}: RevealProps) => {
  const animated = useAnimatedStyle(() => {
    const t = segment(progress.value, at, at + span);
    const transform =
      from === 'below'
        ? [{ translateY: (1 - t) * distance }]
        : from === 'left'
          ? [{ translateX: -(1 - t) * distance }]
          : from === 'right'
            ? [{ translateX: (1 - t) * distance }]
            : from === 'scale'
              ? [{ scale: 0.6 + 0.4 * t }]
              : [];
    return { opacity: t, transform };
  });

  return (
    <Animated.View className={className} style={[style, animated]}>
      {children}
    </Animated.View>
  );
};

/** Valor que oscila 0 → 1 → 0 sem parar enquanto a cena está ativa (pulsos, flutuação). */
export const useLoop = (active: boolean, duration = 1800, delay = 0) => {
  const value = useSharedValue(0);
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    if (!active || reduceMotion) {
      cancelAnimation(value);
      value.value = 0;
      return;
    }
    value.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }),
          withTiming(0, { duration, easing: Easing.inOut(Easing.sin) })
        ),
        -1
      )
    );
    return () => cancelAnimation(value);
  }, [active, delay, duration, reduceMotion, value]);

  return value;
};

/** Alterna entre 0 e 1 a cada `interval` ms enquanto ativo (ex.: almoço ⇄ jantar). */
export const useToggleLoop = (active: boolean, interval = 2800, startDelay = SCENE_DURATION) => {
  const value = useSharedValue(0);
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    cancelAnimation(value);
    value.value = 0;
    if (!active || reduceMotion) return;
    const ease = { duration: 420, easing: Easing.inOut(Easing.cubic) };
    value.value = withDelay(
      startDelay,
      withRepeat(
        withSequence(
          withTiming(1, ease),
          withDelay(interval, withTiming(0, ease)),
          withDelay(interval, withTiming(0, { duration: 0 }))
        ),
        -1
      )
    );
    return () => cancelAnimation(value);
  }, [active, interval, reduceMotion, startDelay, value]);

  return value;
};

export const Panel = ({
  children,
  className,
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: StyleProp<ViewStyle>;
}) => (
  <View
    className={cn('overflow-hidden rounded-[20px] border border-border bg-card', className)}
    style={[
      {
        shadowColor: '#000',
        shadowOpacity: 0.07,
        shadowRadius: 28,
        shadowOffset: { width: 0, height: 10 },
        elevation: 3,
      },
      style,
    ]}>
    {children}
  </View>
);

export const PanelHeader = ({ title, detail }: { title: string; detail?: ReactNode }) => (
  <View className="flex-row items-center justify-between border-b border-border px-4 py-3">
    <Text className="text-[15px] font-semibold">{title}</Text>
    {typeof detail === 'string' ? (
      <Text className="text-[13px] text-muted-foreground" style={tabular}>
        {detail}
      </Text>
    ) : (
      detail
    )}
  </View>
);

import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, View, type LayoutChangeEvent, type LayoutRectangle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  FadeIn,
  FadeOutDown,
  SlideInDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useColorScheme } from '@/utils/use-color-scheme';

/** Mesma mola em tudo que o card faz (altura, entrada, soltar o arraste). */
const SPRING = { damping: 26, stiffness: 260, mass: 0.9 } as const;

const sheetEntering = SlideInDown.springify()
  .damping(SPRING.damping)
  .stiffness(SPRING.stiffness)
  .mass(SPRING.mass);
const sheetExiting = FadeOutDown.duration(180);
const contentEntering = FadeIn.duration(200);

/** Altura da faixa de cima: com alça (pt-2 + 5 + pb-1) ou só o respiro (h-2). */
const HANDLE_HEIGHT = 17;
const TOP_GAP = 8;

/** Arraste que passa disso (ou solta rápido) troca o estado. */
const DISTANCE_TO_COLLAPSE = 56;
const DISTANCE_TO_EXPAND = 28;
const FLING_VELOCITY = 450;
/** Quanto o card cede quando puxado para onde não pode ir. */
const RUBBER_LIMIT = 26;

const rubber = (x: number) => {
  'worklet';
  const sign = x < 0 ? -1 : 1;
  return sign * RUBBER_LIMIT * (1 - 1 / ((Math.abs(x) / RUBBER_LIMIT) * 0.5 + 1));
};

/**
 * Card flutuante de baixo do mapa. Cresce e encolhe com mola quando o conteúdo muda, entra
 * deslizando de baixo e sai descendo. Com `collapsible`, ganha a alça: tocar alterna e arrastar
 * segue o dedo (para baixo recolhe, para cima abre). Recolhido, o card inteiro também arrasta.
 *
 * `contentKey` identifica o que está dentro: quando muda, o card vai direto à altura nova e o
 * conteúdo aparece com fade (com mola, o card novo surgiria no meio da tela e depois desceria).
 * A mola fica para recolher/abrir e para o mesmo conteúdo que cresce ou encolhe.
 * `onFrame` só recebe a posição final, depois que a altura assenta (o mapa enquadra por ela).
 */
export const FloatingSheet = ({
  children,
  contentKey,
  collapsible,
  collapsed,
  onCollapsedChange,
  maxHeight,
  onFrame,
}: {
  children: React.ReactNode;
  contentKey: string;
  collapsible: boolean;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  maxHeight: number | undefined;
  onFrame?: (frame: LayoutRectangle) => void;
}) => {
  const { colors } = useColorScheme();
  const peeking = collapsible && collapsed;
  const fadeKey = `${contentKey}|${peeking ? 'peek' : 'full'}`;
  const dragY = useSharedValue(0);

  // ---- altura: mede o conteúdo e leva o card até ela com mola (-1 = ainda sem medida)
  const height = useSharedValue(-1);
  const [contentHeight, setContentHeight] = useState(0);
  const settling = useRef(false);
  const lastFrame = useRef<LayoutRectangle | null>(null);
  /** Conteúdo trocou e a altura dele ainda não foi aplicada: a próxima medida salta. */
  const snapNext = useRef(false);
  const shown = useRef({ contentKey, peeking });
  // roda antes do efeito da altura (mesma ordem de declaração)
  useEffect(() => {
    const prev = shown.current;
    if (prev.contentKey !== contentKey) snapNext.current = true;
    // recolher/abrir o mesmo conteúdo anima, mesmo se a troca anterior não mudou a altura
    else if (prev.peeking !== peeking) snapNext.current = false;
    shown.current = { contentKey, peeking };
  }, [contentKey, peeking]);

  const settle = useCallback(() => {
    settling.current = false;
    if (lastFrame.current) onFrame?.(lastFrame.current);
  }, [onFrame]);

  useEffect(() => {
    if (!contentHeight) return;
    const chrome = collapsible ? HANDLE_HEIGHT : TOP_GAP;
    const target = Math.min(chrome + contentHeight, maxHeight ?? Infinity);
    if (height.value < 0 || snapNext.current) {
      snapNext.current = false;
      settling.current = false;
      height.value = target;
      return;
    }
    if (Math.abs(height.value - target) < 0.5) {
      if (settling.current) settle();
      return;
    }
    settling.current = true;
    height.value = withSpring(target, SPRING, (finished) => {
      if (finished) scheduleOnRN(settle);
    });
  }, [contentHeight, collapsible, maxHeight, height, settle]);

  const measure = useCallback((h: number) => {
    setContentHeight((prev) => (Math.abs(prev - h) < 0.5 ? prev : h));
  }, []);
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      lastFrame.current = e.nativeEvent.layout;
      if (!settling.current) onFrame?.(e.nativeEvent.layout);
    },
    [onFrame]
  );

  // ---- gestos da alça (e do card inteiro quando recolhido)
  const { handleGesture, bodyGesture } = useMemo(() => {
    const change = (next: boolean) => {
      Haptics.selectionAsync();
      onCollapsedChange(next);
    };
    const pan = () =>
      Gesture.Pan()
        .enabled(collapsible)
        .activeOffsetY([-10, 10])
        .onUpdate((e) => {
          const towardsChange = collapsed ? e.translationY < 0 : e.translationY > 0;
          // aberto, o card desce junto com o dedo; o resto só cede um pouco
          dragY.value =
            towardsChange && !collapsed ? e.translationY * 0.85 : rubber(e.translationY);
        })
        .onEnd((e) => {
          const flip = collapsed
            ? e.translationY < -DISTANCE_TO_EXPAND || e.velocityY < -FLING_VELOCITY
            : e.translationY > DISTANCE_TO_COLLAPSE || e.velocityY > FLING_VELOCITY;
          dragY.value = withSpring(0, { ...SPRING, velocity: e.velocityY });
          if (flip) scheduleOnRN(change, !collapsed);
        });
    const tap = Gesture.Tap()
      .enabled(collapsible)
      .onEnd(() => {
        scheduleOnRN(change, !collapsed);
      });
    return { handleGesture: Gesture.Race(pan(), tap), bodyGesture: pan() };
  }, [collapsible, collapsed, onCollapsedChange, dragY]);

  const sheetStyle = useAnimatedStyle(() =>
    height.value < 0
      ? { transform: [{ translateY: dragY.value }] }
      : { height: height.value, transform: [{ translateY: dragY.value }] }
  );

  return (
    <Animated.View
      entering={sheetEntering}
      exiting={sheetExiting}
      className="mx-2 mb-2 overflow-hidden rounded-[22px]"
      style={[
        {
          backgroundColor: colors.card,
          maxHeight,
          shadowColor: '#000',
          shadowOpacity: 0.12,
          shadowRadius: 24,
          shadowOffset: { width: 0, height: -2 },
          elevation: 8,
        },
        sheetStyle,
      ]}
      onLayout={onLayout}>
      {collapsible ? (
        <GestureDetector gesture={handleGesture}>
          <View
            className="items-center pt-2 pb-1"
            accessibilityRole="button"
            accessibilityState={{ expanded: !collapsed }}>
            <View className="h-[5px] w-9 rounded-full" style={{ backgroundColor: colors.grey4 }} />
          </View>
        </GestureDetector>
      ) : (
        <View className="h-2" />
      )}
      {peeking ? (
        // recolhido o conteúdo é só o resumo: o card inteiro vira área de arraste
        <GestureDetector gesture={bodyGesture}>
          <Animated.View
            key={fadeKey}
            entering={contentEntering}
            className="px-4 pt-2.5 pb-4"
            onLayout={(e) => measure(e.nativeEvent.layout.height)}>
            {children}
          </Animated.View>
        </GestureDetector>
      ) : (
        <ScrollView
          bounces={false}
          style={{ flexShrink: 1, minHeight: 0 }}
          contentContainerClassName="px-4 pt-2.5 pb-4"
          onContentSizeChange={(_, h) => measure(h)}
          showsVerticalScrollIndicator={false}>
          <Animated.View key={fadeKey} entering={contentEntering}>
            {children}
          </Animated.View>
        </ScrollView>
      )}
    </Animated.View>
  );
};

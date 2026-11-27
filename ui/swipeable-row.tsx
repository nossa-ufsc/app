import { useEffect, useRef, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { MMKV } from 'react-native-mmkv';
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';
import { isReduceMotionEnabled } from '@/utils/reduce-motion';

type IconName = keyof typeof Ionicons.glyphMap;

export type SwipeAction = {
  label: string;
  icon: IconName;
  color: string;
  onPress: () => void;
};

type Side = 'leading' | 'trailing';

const ACTION_WIDTH = 76;
/** Fração da linha a partir da qual soltar dispara a primeira ação (swipe completo). */
const FULL_SWIPE = 0.55;

const hints = new MMKV({ id: 'ui-hints' });

/**
 * Linha com ações por swipe, no padrão do Mail/Lembretes:
 * - as ações aparecem aos poucos conforme o dedo arrasta;
 * - passar de ~metade da linha "arma" a primeira ação (vibra, ela ocupa a faixa)
 *   e soltar dispara;
 * - `hintKey`: na primeira vez que a pessoa vê a lista, a linha espia o lado das
 *   ações e volta, para mostrar que dá pra arrastar (uma vez só por chave);
 * - VoiceOver recebe as mesmas ações como `accessibilityActions`.
 * Ações por swipe são atalho: o toque na linha deve levar às mesmas opções.
 *
 * Em cada lado, a ação [0] fica na borda e é a do swipe completo.
 */
export const SwipeableRow = ({
  leading = [],
  trailing = [],
  hintKey,
  children,
}: {
  leading?: SwipeAction[];
  trailing?: SwipeAction[];
  hintKey?: string;
  children: ReactNode;
}) => {
  const { colors } = useColorScheme();
  const ref = useRef<SwipeableMethods | null>(null);
  const rowWidth = useSharedValue(0);
  const peek = useSharedValue(0);
  const armedRef = useRef<Side | null>(null);

  const setArmed = (side: Side | null) => {
    if (side && armedRef.current !== side) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    armedRef.current = side;
  };

  useEffect(() => {
    // a "espiadinha" é só movimento: com "reduzir movimento" fica de fora (as ações seguem
    // acessíveis pelo gesto e pelas ações de acessibilidade)
    if (!hintKey || hints.getBoolean(hintKey) || isReduceMotionEnabled()) return;
    const direction = trailing.length ? -1 : leading.length ? 1 : 0;
    if (!direction) return;
    hints.set(hintKey, true);
    peek.value = withDelay(
      700,
      withSequence(
        withTiming(direction * 56, { duration: 320 }),
        withDelay(450, withTiming(0, { duration: 260 }))
      )
    );
    // só na montagem
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hintKey]);

  const peekStyle = useAnimatedStyle(() => ({ transform: [{ translateX: peek.value }] }));

  const run = (action: SwipeAction) => {
    Haptics.selectionAsync();
    ref.current?.close();
    action.onPress();
  };

  const all = [...leading, ...trailing];

  return (
    <View
      onLayout={(e) => {
        rowWidth.value = e.nativeEvent.layout.width;
      }}
      accessibilityActions={all.map((a) => ({ name: a.label, label: a.label }))}
      onAccessibilityAction={(e) => {
        const action = all.find((a) => a.label === e.nativeEvent.actionName);
        if (action) action.onPress();
      }}>
      <ReanimatedSwipeable
        ref={ref}
        friction={1.4}
        overshootFriction={1.2}
        overshootLeft={leading.length > 0}
        overshootRight={trailing.length > 0}
        leftThreshold={32}
        rightThreshold={32}
        onSwipeableOpen={() => {
          // Fechar dentro do WillOpen é ignorado e a linha fica presa aberta.
          const side = armedRef.current;
          armedRef.current = null;
          const action = side === 'leading' ? leading[0] : side === 'trailing' ? trailing[0] : null;
          if (action) run(action);
        }}
        onSwipeableClose={() => {
          armedRef.current = null;
        }}
        renderLeftActions={
          leading.length
            ? (_, translation) => (
                <ActionsPanel
                  side="leading"
                  actions={leading}
                  translation={translation}
                  peek={peek}
                  rowWidth={rowWidth}
                  onArm={setArmed}
                  onPress={run}
                />
              )
            : undefined
        }
        renderRightActions={
          trailing.length
            ? (_, translation) => (
                <ActionsPanel
                  side="trailing"
                  actions={trailing}
                  translation={translation}
                  peek={peek}
                  rowWidth={rowWidth}
                  onArm={setArmed}
                  onPress={run}
                />
              )
            : undefined
        }>
        <Animated.View style={[{ backgroundColor: colors.card }, peekStyle]}>
          {children}
        </Animated.View>
      </ReanimatedSwipeable>
    </View>
  );
};

const ActionsPanel = ({
  side,
  actions,
  translation,
  peek,
  rowWidth,
  onArm,
  onPress,
}: {
  side: Side;
  actions: SwipeAction[];
  translation: SharedValue<number>;
  /** Deslocamento da dica de swipe, que move só o conteúdo. */
  peek: SharedValue<number>;
  rowWidth: SharedValue<number>;
  onArm: (side: Side | null) => void;
  onPress: (action: SwipeAction) => void;
}) => {
  const sign = side === 'leading' ? 1 : -1;
  const panelWidth = actions.length * ACTION_WIDTH;
  const armed = useSharedValue(0);

  useAnimatedReaction(
    () => {
      const distance = translation.value * sign;
      const threshold = Math.max(rowWidth.value * FULL_SWIPE, panelWidth + 48);
      return distance > threshold ? 1 : 0;
    },
    (next, previous) => {
      if (next === previous) return;
      armed.value = withTiming(next, { duration: 140 });
      runOnJS(onArm)(next ? side : null);
    }
  );

  // Os dois lados ficam empilhados atrás da linha; só o lado sendo revelado aparece,
  // senão a faixa longa de um lado cobre as ações do outro.
  const stripStyle = useAnimatedStyle(() => ({
    opacity: (translation.value + peek.value) * sign > 0 ? 1 : 0,
  }));

  // A ação da borda fica sempre colada no conteúdo enquanto ele passa da faixa.
  const outerIconStyle = useAnimatedStyle(() => {
    const distance = Math.max(0, (translation.value + peek.value) * sign);
    const reveal = interpolate(distance, [0, ACTION_WIDTH], [0.4, 1], 'clamp');
    return {
      opacity: interpolate(distance, [0, ACTION_WIDTH * 0.6], [0, 1], 'clamp'),
      transform: [
        { translateX: sign * Math.max(0, distance - ACTION_WIDTH) * armed.value },
        { scale: reveal + 0.1 * armed.value },
      ],
    };
  });

  const innerStyle = useAnimatedStyle(() => {
    const distance = Math.max(0, (translation.value + peek.value) * sign);
    return {
      opacity:
        interpolate(distance, [ACTION_WIDTH * 0.5, panelWidth], [0, 1], 'clamp') *
        (1 - armed.value),
    };
  });

  const [outer, ...inner] = actions;
  // Ordem na tela: a de borda na extremidade.
  const innerOrdered = side === 'leading' ? inner : [...inner].reverse();

  const outerButton = (
    <Pressable
      key="outer"
      accessibilityLabel={outer.label}
      onPress={() => onPress(outer)}
      style={{ width: ACTION_WIDTH, zIndex: 0 }}
      className="items-center justify-center">
      {/* Faixa da cor da ação que cobre também a sobra do swipe longo. */}
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: 'absolute',
            top: 0,
            bottom: 0,
            width: 1200,
            backgroundColor: outer.color,
            ...(side === 'leading' ? { left: 0 } : { right: 0 }),
          },
          stripStyle,
        ]}
      />
      <Animated.View style={outerIconStyle} className="items-center gap-1">
        <Ionicons name={outer.icon} size={21} color="#fff" />
        <Text className="text-[12px] font-medium text-white" numberOfLines={1}>
          {outer.label}
        </Text>
      </Animated.View>
    </Pressable>
  );

  const innerButtons = innerOrdered.map((action) => (
    <Animated.View key={action.label} style={[{ width: ACTION_WIDTH, zIndex: 1 }, innerStyle]}>
      <Pressable
        accessibilityLabel={action.label}
        onPress={() => onPress(action)}
        className="flex-1 items-center justify-center gap-1"
        style={{ backgroundColor: action.color }}>
        <Ionicons name={action.icon} size={21} color="#fff" />
        <Text className="text-[12px] font-medium text-white" numberOfLines={1}>
          {action.label}
        </Text>
      </Pressable>
    </Animated.View>
  ));

  return (
    // Fora da árvore de acessibilidade: o VoiceOver usa as accessibilityActions da linha.
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: panelWidth, flexDirection: 'row' }}>
      {side === 'leading' ? [outerButton, ...innerButtons] : [...innerButtons, outerButton]}
    </View>
  );
};

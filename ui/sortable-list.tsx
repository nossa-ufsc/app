import { useEffect, useState } from 'react';
import { useWindowDimensions, View, type AccessibilityActionEvent } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  interpolate,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { moveItem } from '@/utils/move-item';
import { useColorScheme } from '@/utils/use-color-scheme';

const ROW_HEIGHT = 52;
const HANDLE_SIZE = 24;
const SETTLE = { duration: 220, easing: Easing.bezier(0.22, 1, 0.36, 1) } as const;

const tick = () => {
  Haptics.selectionAsync();
};
const lift = () => {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
};

/** Para quem usa leitor de tela: vai no elemento principal da linha, no lugar do arraste. */
export interface SortableRowA11y {
  /** "2 de 5". */
  position: string;
  accessibilityActions: { name: string; label: string }[];
  onAccessibilityAction: (event: AccessibilityActionEvent) => void;
}

/**
 * Lista curta em cartão, reordenada arrastando pela alça. A ordem durante o arraste vive na thread
 * de UI (`order`); `onReorder` só recebe a final, quando a pessoa solta. Itens podem entrar e sair:
 * as outras linhas deslizam para o lugar.
 */
export const SortableList = <T extends string>({
  items,
  onReorder,
  renderRow,
}: {
  items: T[];
  onReorder: (items: T[]) => void;
  /** Conteúdo à direita da alça, com a altura da linha. */
  renderRow: (item: T, a11y: SortableRowA11y) => React.ReactNode;
}) => {
  const { t } = useTranslation();
  const { fontScale } = useWindowDimensions();
  const rowHeight = Math.round(ROW_HEIGHT * Math.max(1, fontScale));
  const order = useSharedValue(items);
  const dragging = useSharedValue<T | null>(null);
  const cardHeight = useSharedValue(items.length);

  // As linhas ficam na ordem em que entraram e só a posição muda: remontar ao soltar piscaria.
  const [rows, setRows] = useState(items);
  if (rows.length !== items.length || rows.some((row) => !items.includes(row))) {
    setRows([
      ...rows.filter((row) => items.includes(row)),
      ...items.filter((item) => !rows.includes(item)),
    ]);
  }

  // Mudança vinda de fora (entrou, saiu, voltou ao padrão). Ao soltar, já é a mesma ordem.
  const signature = items.join(';');
  useEffect(() => {
    order.value = items;
    cardHeight.value = withTiming(items.length, SETTLE);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  const moveBy = (item: T, delta: number) => {
    const to = items.indexOf(item) + delta;
    if (to < 0 || to >= items.length) return;
    const next = moveItem(items, item, to);
    order.value = next;
    tick();
    onReorder(next);
  };

  const cardStyle = useAnimatedStyle(() => ({ height: cardHeight.value * rowHeight }));

  return (
    <Animated.View
      className="rounded-xl bg-card"
      style={[{ borderCurve: 'continuous' }, cardStyle]}>
      {items.slice(1).map((_, index) => (
        <View
          key={index}
          className="absolute right-0 left-[52px] h-px bg-border"
          style={{ top: rowHeight * (index + 1) }}
        />
      ))}
      {rows.map((item) => {
        const index = items.indexOf(item);
        return (
          <SortableRow
            key={item}
            item={item}
            index={index}
            count={items.length}
            height={rowHeight}
            order={order}
            dragging={dragging}
            onDrop={onReorder}>
            {renderRow(item, {
              position: t('reorder.position', { position: index + 1, total: items.length }),
              accessibilityActions: [
                ...(index > 0 ? [{ name: 'moveUp', label: t('reorder.moveUp') }] : []),
                ...(index < items.length - 1
                  ? [{ name: 'moveDown', label: t('reorder.moveDown') }]
                  : []),
              ],
              onAccessibilityAction: ({ nativeEvent: { actionName } }) => {
                if (actionName === 'moveUp') moveBy(item, -1);
                else if (actionName === 'moveDown') moveBy(item, 1);
              },
            })}
          </SortableRow>
        );
      })}
    </Animated.View>
  );
};

const SortableRow = <T extends string>({
  item,
  index,
  count,
  height,
  order,
  dragging,
  onDrop,
  children,
}: {
  item: T;
  index: number;
  count: number;
  height: number;
  order: SharedValue<T[]>;
  dragging: SharedValue<T | null>;
  onDrop: (items: T[]) => void;
  children: React.ReactNode;
}) => {
  const { colors, isDarkColorScheme } = useColorScheme();
  /** Posição em linhas, não em pontos: segue certa se a altura mudar com o tamanho da fonte. */
  const slot = useSharedValue(index);
  const startSlot = useSharedValue(index);
  const startY = useSharedValue(0);
  const lifted = useSharedValue(0);

  useAnimatedReaction(
    () => order.value.indexOf(item),
    (next, previous) => {
      if (previous === null || next === -1 || next === previous || dragging.value === item) return;
      slot.value = withTiming(next, SETTLE);
    }
  );

  // Saiu da lista no meio do arraste: libera as outras linhas.
  useEffect(
    () => () => {
      if (dragging.value === item) dragging.value = null;
    },
    [dragging, item]
  );

  // A linha sobe já no toque da alça, antes da rolagem e do gesto que fecha o modal. Com
  // `minDistance(0)` só subiria no primeiro movimento e ficaria atrás do dedo; 0 ms desliga.
  // Só a alça arrasta: a linha inteira confundiria com o toque nela.
  const handleGesture = Gesture.Pan()
    .activateAfterLongPress(1)
    .maxPointers(1)
    .onStart((e) => {
      // Um dedo por vez: uma segunda linha não sobe enquanto outra está no ar.
      if (dragging.value !== null) return;
      dragging.value = item;
      startSlot.value = order.value.indexOf(item);
      startY.value = e.absoluteY;
      lifted.value = withTiming(1, SETTLE);
      scheduleOnRN(lift);
    })
    .onUpdate((e) => {
      if (dragging.value !== item) return;
      // `translationY` no iOS desconta o começo do movimento: a linha ficaria atrás do dedo.
      const moved = (e.absoluteY - startY.value) / height;
      slot.value = Math.min(count - 1, Math.max(0, startSlot.value + moved));
      const target = Math.round(slot.value);
      if (target === order.value.indexOf(item)) return;
      order.value = moveItem(order.value, item, target);
      scheduleOnRN(tick);
    })
    .onFinalize(() => {
      if (dragging.value !== item) return;
      const target = order.value.indexOf(item);
      dragging.value = null;
      slot.value = withTiming(target, SETTLE);
      lifted.value = withTiming(0, SETTLE);
      if (target !== startSlot.value) scheduleOnRN(onDrop, order.value);
    });

  const rowStyle = useAnimatedStyle(() => ({
    zIndex: lifted.value > 0 ? 1 : 0,
    shadowOpacity: interpolate(lifted.value, [0, 1], [0, 0.16]),
    elevation: interpolate(lifted.value, [0, 1], [0, 6]),
    transform: [
      { translateY: slot.value * height },
      { scale: interpolate(lifted.value, [0, 1], [1, 1.02]) },
    ],
  }));
  // Só a linha no ar tem fundo; parada, deixa ver os separadores do cartão.
  const surfaceStyle = useAnimatedStyle(() => ({ opacity: lifted.value }));

  return (
    <Animated.View
      className="absolute inset-x-0 top-0 flex-row items-center"
      style={[
        { height, shadowColor: '#000', shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
        rowStyle,
      ]}>
      <Animated.View
        className="absolute inset-0 rounded-xl"
        style={[
          // No escuro a sombra não aparece: quem destaca a linha é um cinza acima do cartão.
          {
            borderCurve: 'continuous',
            backgroundColor: isDarkColorScheme ? colors.grey5 : colors.card,
          },
          surfaceStyle,
        ]}
      />
      <GestureDetector gesture={handleGesture}>
        <View
          className="h-full justify-center pr-3 pl-4"
          collapsable={false}
          // Quem usa leitor de tela move pelas ações da linha.
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants">
          <Ionicons name="reorder-three" size={HANDLE_SIZE} color={colors.grey2} />
        </View>
      </GestureDetector>
      {children}
    </Animated.View>
  );
};

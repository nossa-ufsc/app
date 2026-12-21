import { useCallback, useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import {
  cancelAnimation,
  Easing,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { isReduceMotionEnabled } from '@/utils/reduce-motion';

const SNAP_DURATION = 200;
const SNAP_EASING = Easing.bezier(0.22, 1, 0.36, 1);
/** Abaixo disso o dedo soltou sem impulso: não vem `onMomentumEnd`, então encaixa já. */
const REST_VELOCITY = 0.05;

/**
 * Barra fixa no topo de uma lista que sai junto com a rolagem para baixo e volta assim
 * que a pessoa rola para cima (o padrão dos feeds). Tudo roda na thread de UI e só mexe
 * em `transform`, então não refaz layout nem depende do JS estar livre.
 *
 * A barra fica por cima da lista (`position: absolute`), e a lista recebe `barHeight`
 * de respiro no topo.
 */
export function useHideOnScroll(estimatedHeight: number) {
  // Altura em estado só para o respiro da lista; a animação lê o shared value.
  const [barHeight, setBarHeight] = useState(estimatedHeight);
  const height = useSharedValue(estimatedHeight);
  /** 0 = à mostra, `-height` = escondida. */
  const offset = useSharedValue(0);
  const lastY = useSharedValue(0);
  const reduceMotion = isReduceMotionEnabled();

  const onBarLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const next = Math.round(event.nativeEvent.layout.height);
      if (next <= 0) return;
      height.value = next;
      setBarHeight(next);
    },
    [height]
  );

  const onScroll = useAnimatedScrollHandler(
    {
      onBeginDrag: (event) => {
        cancelAnimation(offset);
        lastY.value = event.contentOffset.y + (event.contentInset?.top ?? 0);
      },
      onScroll: (event) => {
        const y = event.contentOffset.y + (event.contentInset?.top ?? 0);
        const dy = y - lastY.value;
        lastY.value = y;
        // No topo (e no elástico do iOS acima dele) a barra está sempre à mostra.
        if (y <= 0) {
          offset.value = 0;
          return;
        }
        // Elástico no fim da lista: o recuo não é a pessoa rolando para cima.
        const maxY = event.contentSize.height - event.layoutMeasurement.height;
        if (y >= maxY) return;
        offset.value = Math.min(0, Math.max(-height.value, offset.value - dy));
      },
      onEndDrag: (event) => {
        if (Math.abs(event.velocity?.y ?? 0) > REST_VELOCITY) return;
        const y = event.contentOffset.y + (event.contentInset?.top ?? 0);
        // Perto do topo esconder deixaria um vão no lugar da barra.
        const target = y < height.value || offset.value > -height.value / 2 ? 0 : -height.value;
        offset.value = reduceMotion
          ? target
          : withTiming(target, { duration: SNAP_DURATION, easing: SNAP_EASING });
      },
      onMomentumEnd: (event) => {
        const y = event.contentOffset.y + (event.contentInset?.top ?? 0);
        const target = y < height.value || offset.value > -height.value / 2 ? 0 : -height.value;
        offset.value = reduceMotion
          ? target
          : withTiming(target, { duration: SNAP_DURATION, easing: SNAP_EASING });
      },
    },
    [reduceMotion]
  );

  const barStyle = useAnimatedStyle(() => ({ transform: [{ translateY: offset.value }] }));

  /** Traz a barra de volta (trocou de aba ou de filtro: o conteúdo é outro). */
  const reveal = useCallback(() => {
    offset.value = reduceMotion
      ? 0
      : withTiming(0, { duration: SNAP_DURATION, easing: SNAP_EASING });
  }, [offset, reduceMotion]);

  return { barHeight, barStyle, onBarLayout, onScroll, reveal };
}

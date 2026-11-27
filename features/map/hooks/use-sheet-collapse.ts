import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Gesture } from 'react-native-gesture-handler';

/**
 * Card recolhido (só o resumo) ou aberto. Volta ao estado inicial sempre que `resetKey` muda (o
 * conteúdo do card mudou). A alça aceita arrastar (para cima abre, para baixo recolhe) e tocar.
 */
export type SheetGesture = ReturnType<typeof Gesture.Race>;

export function useSheetCollapse(resetKey: string, startCollapsed: boolean) {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setCollapsed(startCollapsed);
    // só a troca de conteúdo reinicia: `startCollapsed` sozinho não fecha um card aberto à mão
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  const toggle = useCallback(() => {
    Haptics.selectionAsync();
    setCollapsed((c) => !c);
  }, []);
  const expand = useCallback(() => {
    Haptics.selectionAsync();
    setCollapsed(false);
  }, []);

  const handleGesture = useMemo(() => {
    const drag = Gesture.Pan()
      .runOnJS(true)
      .activeOffsetY([-12, 12])
      .onEnd((e) => {
        if (Math.abs(e.translationY) < 20 && Math.abs(e.velocityY) < 300) return;
        const up = e.translationY < 0;
        setCollapsed((c) => {
          if (c === !up) return c;
          Haptics.selectionAsync();
          return !up;
        });
      });
    const tap = Gesture.Tap()
      .runOnJS(true)
      .onEnd(() => {
        Haptics.selectionAsync();
        setCollapsed((c) => !c);
      });
    return Gesture.Race(drag, tap);
  }, []);

  return { collapsed, toggle, expand, handleGesture };
}

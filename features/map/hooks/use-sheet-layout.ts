import { useCallback, useEffect, useMemo, useState } from 'react';
import type { LayoutChangeEvent, LayoutRectangle } from 'react-native';

/** Altura do card antes da primeira medida: o mapa já nasce enquadrado acima dele. */
const DEFAULT_BOTTOM_INSET = 240;
const DEFAULT_TOP_BAR_BOTTOM = 120;
/** Fração da tela que o card pode ocupar. */
const MAX_SHEET_FRACTION = 0.58;

/**
 * Medidas da UI por cima do mapa (fim da barra de cima, topo do card) viram os recortes que o
 * mapa respeita ao enquadrar. Sem card, o recorte de baixo é zero e o mapa usa a tela toda.
 */
export function useSheetLayout(hasSheet: boolean) {
  const [layout, setLayout] = useState({
    rootH: 0,
    topBarBottom: DEFAULT_TOP_BAR_BOTTOM,
    sheetTop: 0,
  });

  useEffect(() => {
    if (!hasSheet) setLayout((l) => (l.sheetTop === l.rootH ? l : { ...l, sheetTop: l.rootH }));
  }, [hasSheet, layout.rootH]);

  const onRootLayout = useCallback((e: LayoutChangeEvent) => {
    const rootH = e.nativeEvent.layout.height;
    setLayout((l) => (l.rootH === rootH ? l : { ...l, rootH }));
  }, []);
  const onTopBarLayout = useCallback((e: LayoutChangeEvent) => {
    const { y, height } = e.nativeEvent.layout;
    const topBarBottom = y + height;
    setLayout((l) => (l.topBarBottom === topBarBottom ? l : { ...l, topBarBottom }));
  }, []);
  /** Recebe o quadro já assentado do card (sem os passos da animação de altura). */
  const onSheetLayout = useCallback((frame: LayoutRectangle) => {
    const sheetTop = frame.y;
    setLayout((l) => (Math.abs(l.sheetTop - sheetTop) < 1 ? l : { ...l, sheetTop }));
  }, []);

  const insets = useMemo(
    () => ({
      top: layout.topBarBottom + 6,
      bottom:
        layout.rootH && layout.sheetTop ? layout.rootH - layout.sheetTop : DEFAULT_BOTTOM_INSET,
    }),
    [layout]
  );

  return {
    insets,
    /** Já mediu a tela (antes disso o card fica visível mesmo com a busca aberta). */
    measured: layout.rootH > 0,
    topBarBottom: layout.topBarBottom,
    sheetMaxHeight: layout.rootH ? layout.rootH * MAX_SHEET_FRACTION : undefined,
    onRootLayout,
    onTopBarLayout,
    onSheetLayout,
  };
}

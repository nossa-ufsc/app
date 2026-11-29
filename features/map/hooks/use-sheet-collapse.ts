import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useState } from 'react';

/**
 * Card recolhido (só o resumo) ou aberto. Volta ao estado inicial sempre que `resetKey` muda (o
 * conteúdo do card mudou). Os gestos da alça ficam no `FloatingSheet`, que chama `set`.
 */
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

  return { collapsed, set: setCollapsed, toggle, expand, resetKey };
}

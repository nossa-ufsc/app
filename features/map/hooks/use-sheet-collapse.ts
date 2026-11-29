import * as Haptics from 'expo-haptics';
import { useCallback, useState } from 'react';

/**
 * Card recolhido (só o resumo) ou aberto. Volta ao estado inicial sempre que `resetKey` muda (o
 * conteúdo do card mudou). Os gestos da alça ficam no `FloatingSheet`, que chama `set`.
 */
export function useSheetCollapse(resetKey: string, startCollapsed: boolean) {
  const [collapsed, setCollapsed] = useState(startCollapsed);
  const [seenKey, setSeenKey] = useState(resetKey);

  // reinicia no próprio render em que o conteúdo muda (num efeito, o card novo apareceria aberto
  // por um quadro e depois desceria). Só a troca de conteúdo reinicia: `startCollapsed` sozinho
  // não fecha um card aberto à mão.
  if (seenKey !== resetKey) {
    setSeenKey(resetKey);
    setCollapsed(startCollapsed);
  }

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

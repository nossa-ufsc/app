import { useCallback, useMemo, useRef, useState } from 'react';

import type { MapPlace, WalkEta } from '../types';

/** Grade (m) da posição que conta como "o aluno andou": mexer menos não recalcula os tempos. */
const MOVE_GRID_M = 10;

/**
 * Tempos a pé de "você" até os lugares em `ids`, calculados pelo motor do mapa. Só pede de novo
 * quando a lista muda ou o aluno anda uma quadra da grade.
 */
export function useWalkEtas({
  me,
  ids,
  ready,
}: {
  me: MapPlace | null;
  ids: string[];
  ready: boolean;
}) {
  const [etas, setEtas] = useState<Record<string, WalkEta>>({});
  const nonce = useRef(0);

  const meCell = me
    ? `${Math.round(me.p[0] / MOVE_GRID_M)},${Math.round(me.p[1] / MOVE_GRID_M)}`
    : '-';
  const key = `${meCell}|${ids.join(',')}`;
  const request = useMemo(
    () => (me && ids.length && ready ? { origin: 'me', ids, nonce: ++nonce.current } : null),
    // a chave já resume `me` e `ids`: objetos novos com o mesmo conteúdo não refazem o pedido
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, ready]
  );

  const onEtas = useCallback((e: Record<string, WalkEta>) => setEtas(e), []);
  return { etas, request, onEtas };
}

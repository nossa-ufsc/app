import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

/**
 * Props padrão de virtualização para listas longas (FlatList / SectionList).
 * Mantém uma janela razoável fora da tela sem estourar memória no Android.
 */
export const LIST_PERF_PROPS = {
  initialNumToRender: 10,
  maxToRenderPerBatch: 8,
  windowSize: 9,
  updateCellsBatchingPeriod: 40,
  removeClippedSubviews: Platform.OS === 'android',
} as const;

type PaginationStatus = 'LoadingFirstPage' | 'CanLoadMore' | 'LoadingMore' | 'Exhausted';

/**
 * Quando uma página volta vazia ou muito curta (por filtro de bloqueados, posts removidos
 * ou filtro em memória como "confirmadas"), o usuário não consegue rolar para disparar
 * `onEndReached`. Este hook busca automaticamente até preencher `minItems` (ou esgotar),
 * com limite de segurança para nunca entrar em loop.
 */
export function useAutoFillPagination({
  status,
  loadMore,
  visibleCount,
  pageSize,
  minItems = 5,
  resetKey,
}: {
  status: PaginationStatus;
  loadMore: (numItems: number) => void;
  visibleCount: number;
  pageSize: number;
  minItems?: number;
  /** Qualquer valor primitivo que represente os filtros ativos (reseta o limite ao mudar). */
  resetKey?: string;
}) {
  const attemptsRef = useRef(0);
  const lastKeyRef = useRef(resetKey);

  if (lastKeyRef.current !== resetKey) {
    lastKeyRef.current = resetKey;
    attemptsRef.current = 0;
  }

  useEffect(() => {
    if (status !== 'CanLoadMore') return;
    if (visibleCount >= minItems) return;
    if (attemptsRef.current >= 4) return;
    attemptsRef.current += 1;
    loadMore(pageSize);
  }, [status, visibleCount, minItems, pageSize, loadMore]);
}

/**
 * Estado otimista para ações binárias com contador (voto em post/comentário, confirmação).
 * Atualiza a UI na hora (0 ms) e reverte automaticamente se o servidor rejeitar.
 */
export function useOptimisticCountToggle(
  serverActive: boolean,
  serverCount: number,
  onToggle: () => Promise<unknown> | void,
  onError?: (error: unknown) => void
) {
  const [optimistic, setOptimistic] = useState<{ active: boolean; count: number } | null>(null);
  const inFlightRef = useRef(false);

  // Quando o servidor devolve o novo estado, limpa o override local.
  useEffect(() => {
    if (!inFlightRef.current) {
      setOptimistic(null);
    }
  }, [serverActive, serverCount]);

  const active = optimistic ? optimistic.active : serverActive;
  const count = optimistic ? optimistic.count : serverCount;

  const toggle = useCallback(() => {
    const nextActive = !active;
    const nextCount = Math.max(0, count + (nextActive ? 1 : -1));
    setOptimistic({ active: nextActive, count: nextCount });
    inFlightRef.current = true;

    Promise.resolve(onToggle())
      .catch((error) => {
        setOptimistic(null);
        onError?.(error);
      })
      .finally(() => {
        inFlightRef.current = false;
      });
  }, [active, count, onToggle, onError]);

  return { active, count, toggle };
}

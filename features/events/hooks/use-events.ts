import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { usePaginatedQuery, useQuery as useConvexQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { isConvexConfigured } from '@/utils/convex';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import type { Event, EventCategory } from '@/types';
import type { EventCategoryFilter } from '../utils/event-list';
import { rememberEvents } from '../utils/event-cache';

export const EVENTS_PAGE_SIZE = 15;
/** Teto de `limit` em `events.listPreview`. */
const PREVIEW_MAX_LIMIT = 20;

/**
 * Meia-noite local em UTC (`2026-11-27T03:00:00`), sem milissegundos. Os `end_date` estão
 * em UTC: mandar só o dia local deixava passar o que acabou entre 21h e 23:59 de ontem.
 * Muda uma vez por dia, então a consulta continua compartilhada no cache.
 */
export const localDayCutoff = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString().slice(0, 19);
};

const isOver = (event: Event, nowMs: number) => new Date(event.end_date).getTime() < nowMs;

/**
 * Relógio das listas de eventos: o corte do servidor acompanha a virada do dia e o
 * `nowMs` tira o que já acabou hoje. Atualiza no intervalo e quando o app volta do fundo.
 */
const useEventsClock = (intervalMs: number) => {
  // setState com a mesma string não re-renderiza: o corte só muda quando o dia vira.
  const [cutoff, setCutoff] = useState(localDayCutoff);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const tick = useCallback(() => {
    setCutoff(localDayCutoff());
    setNowMs(Date.now());
  }, []);
  useEffect(() => {
    const timer = setInterval(tick, intervalMs);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') tick();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [intervalMs, tick]);
  return { cutoff, nowMs, tick };
};

/** Prévia enxuta para o carrossel da Home (em vez de baixar todos os eventos do campus). */
export const useEventsPreview = (limit = 8, category: EventCategoryFilter = 'all') => {
  const campus = useEnvironmentStore((state) => state.campus);
  // A Home fica montada por dias.
  const { cutoff, nowMs } = useEventsClock(5 * 60 * 1000);

  const shouldQuery = isConvexConfigured && !!campus;
  const result = useConvexQuery(
    api.events.listPreview,
    shouldQuery
      ? {
          campus: campus!,
          minEndDateIso: cutoff,
          // folga para o filtro de encerrados abaixo
          limit: Math.min(limit * 2, PREVIEW_MAX_LIMIT),
          category: category === 'all' ? undefined : category,
        }
      : 'skip'
  );

  // O detalhe abre com estes enquanto o `getById` não chega.
  useEffect(() => rememberEvents(result as Event[] | undefined), [result]);

  const categories = useConvexQuery(
    api.events.listAvailableCategories,
    shouldQuery ? { campus: campus!, minEndDateIso: cutoff } : 'skip'
  );

  // O servidor corta na meia-noite; o que já acabou hoje sai aqui.
  const data = useMemo(
    () => (result as Event[] | undefined)?.filter((event) => !isOver(event, nowMs)).slice(0, limit),
    [result, nowMs, limit]
  );

  return {
    data: data ?? (shouldQuery ? undefined : []),
    isLoading: shouldQuery && result === undefined,
    categories: (categories as EventCategory[] | undefined) ?? [],
    categoriesLoaded: !shouldQuery || categories !== undefined,
  };
};

/** Lista paginada de eventos do campus + categorias disponíveis em query leve separada. */
export const usePaginatedEvents = (category: EventCategoryFilter) => {
  const campus = useEnvironmentStore((state) => state.campus);
  // Por minuto: a aba mostra "acontecendo agora" e o card depende de `now`.
  const { cutoff, nowMs, tick } = useEventsClock(60 * 1000);
  const refetch = useCallback(async () => tick(), [tick]);

  const shouldQuery = isConvexConfigured && !!campus;
  const paginated = usePaginatedQuery(
    api.events.listPaginated,
    shouldQuery
      ? {
          campus: campus!,
          minEndDateIso: cutoff,
          category: category === 'all' ? undefined : category,
        }
      : 'skip',
    { initialNumItems: EVENTS_PAGE_SIZE }
  );

  const categories = useConvexQuery(
    api.events.listAvailableCategories,
    shouldQuery ? { campus: campus!, minEndDateIso: cutoff } : 'skip'
  );

  useEffect(() => rememberEvents(paginated.results as Event[] | undefined), [paginated.results]);

  // O servidor corta na meia-noite; o que já acabou hoje sai aqui.
  const results = useMemo(
    () => ((paginated.results as Event[] | undefined) ?? []).filter((e) => !isOver(e, nowMs)),
    [paginated.results, nowMs]
  );

  return {
    results,
    now: nowMs,
    status: shouldQuery ? paginated.status : ('Exhausted' as const),
    loadMore: paginated.loadMore,
    categories: (categories as EventCategory[] | undefined) ?? [],
    categoriesLoaded: !shouldQuery || categories !== undefined,
    isLoading: shouldQuery && paginated.status === 'LoadingFirstPage',
    refetch,
  };
};

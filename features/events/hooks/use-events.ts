import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { usePaginatedQuery, useQuery as useConvexQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { isConvexConfigured } from '@/utils/convex';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import type { Event, EventCategory } from '@/types';
import type { EventCategoryFilter } from '../utils/event-list';

export const EVENTS_PAGE_SIZE = 15;
/** Teto de `limit` em `events.listPreview`. */
const PREVIEW_MAX_LIMIT = 20;

/** Data local `YYYY-MM-DD`: precisão de dia para a consulta ser compartilhada no cache. */
export const localDay = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const useEvents = () => {
  const campus = useEnvironmentStore((state) => state.campus);
  // Só muda quando o dia vira (setState com a mesma string não re-renderiza).
  const [cutoffDay, setCutoffDay] = useState(localDay);

  const shouldQuery = isConvexConfigured && !!campus;
  const result = useConvexQuery(
    api.events.listByCampus,
    shouldQuery ? { campus: campus!, minEndDateIso: cutoffDay } : 'skip'
  );

  const refetch = useCallback(async () => {
    setCutoffDay(localDay());
  }, []);

  return {
    data: (result as Event[] | undefined) ?? (shouldQuery ? undefined : []),
    isLoading: shouldQuery && result === undefined,
    error: null as Error | null,
    refetch,
  };
};

/** Prévia enxuta para o carrossel da Home (em vez de baixar todos os eventos do campus). */
export const useEventsPreview = (limit = 8, category: EventCategoryFilter = 'all') => {
  const campus = useEnvironmentStore((state) => state.campus);
  // A Home fica montada por dias: o corte acompanha a virada do dia e a volta do fundo.
  const [cutoffDay, setCutoffDay] = useState(localDay);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => {
      setCutoffDay(localDay());
      setNowMs(Date.now());
    };
    const timer = setInterval(tick, 5 * 60 * 1000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') tick();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, []);

  const shouldQuery = isConvexConfigured && !!campus;
  const result = useConvexQuery(
    api.events.listPreview,
    shouldQuery
      ? {
          campus: campus!,
          minEndDateIso: cutoffDay,
          // folga para o filtro de encerrados abaixo
          limit: Math.min(limit * 2, PREVIEW_MAX_LIMIT),
          category: category === 'all' ? undefined : category,
        }
      : 'skip'
  );

  const categories = useConvexQuery(
    api.events.listAvailableCategories,
    shouldQuery ? { campus: campus!, minEndDateIso: cutoffDay } : 'skip'
  );

  // O servidor corta por dia; o que já acabou hoje (end_date < agora) sai aqui.
  const data = useMemo(
    () =>
      (result as Event[] | undefined)
        ?.filter((event) => !(new Date(event.end_date).getTime() < nowMs))
        .slice(0, limit),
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
  const [cutoffDay, setCutoffDay] = useState(localDay);

  const shouldQuery = isConvexConfigured && !!campus;
  const paginated = usePaginatedQuery(
    api.events.listPaginated,
    shouldQuery
      ? {
          campus: campus!,
          minEndDateIso: cutoffDay,
          category: category === 'all' ? undefined : category,
        }
      : 'skip',
    { initialNumItems: EVENTS_PAGE_SIZE }
  );

  const categories = useConvexQuery(
    api.events.listAvailableCategories,
    shouldQuery ? { campus: campus!, minEndDateIso: cutoffDay } : 'skip'
  );

  const refetch = useCallback(async () => {
    setCutoffDay(localDay());
  }, []);

  return {
    results: (paginated.results as Event[]) ?? [],
    status: shouldQuery ? paginated.status : ('Exhausted' as const),
    loadMore: paginated.loadMore,
    categories: (categories as EventCategory[] | undefined) ?? [],
    categoriesLoaded: !shouldQuery || categories !== undefined,
    isLoading: shouldQuery && paginated.status === 'LoadingFirstPage',
    refetch,
  };
};

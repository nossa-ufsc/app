import { useEffect, useMemo } from 'react';
import { useQuery as useConvexQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { isConvexConfigured } from '@/utils/convex';
import type { Event } from '@/types';
import { forgetEvent, getCachedEvent, rememberEvents } from '../utils/event-cache';

/**
 * Um evento específico em tempo real via Convex (útil para deep links e tela de detalhes).
 * Enquanto o `getById` não chega, usa o evento que as listas já trouxeram.
 */
export const useEvent = (id: string | undefined) => {
  const shouldQuery = isConvexConfigured && !!id;
  const result = useConvexQuery(api.events.getById, shouldQuery ? { id: id! } : 'skip') as
    Event | null | undefined;
  const cached = useMemo(() => getCachedEvent(id), [id]);

  useEffect(() => {
    if (result) rememberEvents([result]);
    else if (result === null && id) forgetEvent(id);
  }, [result, id]);

  // `undefined` é carregando (vale o cache); `null` é removido/recusado (não vale).
  const data = result !== undefined ? result : (cached ?? null);

  return {
    data,
    isLoading: shouldQuery && result === undefined && !cached,
    error: null as Error | null,
  };
};

import { useQuery as useConvexQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { isConvexConfigured } from '@/utils/convex';
import type { Event } from '@/types';

/**
 * Um evento específico em tempo real via Convex (útil para deep links e tela de detalhes).
 */
export const useEvent = (id: string | undefined) => {
  const shouldQuery = isConvexConfigured && !!id;
  const result = useConvexQuery(api.events.getById, shouldQuery ? { id: id! } : 'skip');

  return {
    data: (result as Event | null | undefined) ?? null,
    isLoading: shouldQuery && result === undefined,
    error: null as Error | null,
  };
};

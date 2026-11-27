import { useEffect, useMemo } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import type { Event } from '@/types';
import { isConvexConfigured } from '@/utils/convex';
import { useCalendar, useSavedEventsList } from '@/features/calendar/hooks/use-calendar';
import { rememberEvents } from '../utils/event-cache';

/**
 * Mantém os snapshots dos eventos salvos na agenda atualizados consultando apenas
 * os IDs salvos (`events.getByIds`), independente da paginação da lista de eventos.
 */
export const useSyncSavedEvents = () => {
  const savedEvents = useSavedEventsList();
  const { refreshSavedEvents } = useCalendar();

  const ids = useMemo(
    () =>
      Array.from(new Set(savedEvents.map((saved) => saved.eventId)))
        .sort()
        .slice(0, 50),
    [savedEvents]
  );

  const fresh = useQuery(
    api.events.getByIds,
    isConvexConfigured && ids.length > 0 ? { ids } : 'skip'
  ) as Event[] | undefined;

  useEffect(() => {
    if (!fresh?.length) return;
    rememberEvents(fresh);
    refreshSavedEvents(fresh);
    // `refreshSavedEvents` é recriado a cada render; só os dados frescos importam.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh]);
};

import { useConvexAuth, useMutation, useQuery } from 'convex/react';
import { usePostHog } from 'posthog-react-native';
import type { FunctionReturnType } from 'convex/server';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { isConvexConfigured } from '@/utils/convex';

export type AttendanceSummary = NonNullable<
  FunctionReturnType<typeof api.eventAttendance.getSummary>
>;
export type Attendee = AttendanceSummary['preview'][number];

/**
 * Presença no evento: resumo em tempo real e a mutation com atualização otimista
 * (o botão e o total mudam na hora; o servidor corrige se algo falhar).
 */
export const useEventAttendance = (eventId: string | undefined) => {
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  const posthog = usePostHog();
  const enabled = isConvexConfigured && isAuthenticated && !!eventId;
  const summary = useQuery(
    api.eventAttendance.getSummary,
    enabled ? { eventId: eventId! } : 'skip'
  );

  const setAttending = useMutation(api.eventAttendance.setAttending).withOptimisticUpdate(
    (store, args) => {
      const current = store.getQuery(api.eventAttendance.getSummary, { eventId: args.eventId });
      if (!current || current.attending === args.attending) return;
      const delta = args.attending ? 1 : -1;
      store.setQuery(
        api.eventAttendance.getSummary,
        { eventId: args.eventId },
        {
          ...current,
          attending: args.attending,
          total: Math.max(0, current.total + delta),
          sameCourse: current.course ? Math.max(0, current.sameCourse + delta) : current.sameCourse,
          needsNotice: args.attending ? false : current.needsNotice,
        }
      );
    }
  );

  return {
    /** Sem login (ou sem Convex) a presença não aparece. */
    enabled,
    summary: summary ?? null,
    /** Inclui o login ainda resolvendo, para não piscar o estado de "sem login". */
    isLoading: (isConvexConfigured && authLoading) || (enabled && summary === undefined),
    // Conta no toque: offline a mutation fica na fila e o PostHog também guarda o evento.
    setAttending: (attending: boolean, acknowledgeNotice?: boolean) => {
      posthog.capture('event_attendance_set', { attending });
      return setAttending({ eventId: eventId as Id<'events'>, attending, acknowledgeNotice });
    },
  };
};

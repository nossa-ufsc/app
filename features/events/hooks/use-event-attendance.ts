import { useEffect, useMemo } from 'react';
import { useConvexAuth, useMutation, useQuery } from 'convex/react';
import { usePostHog } from 'posthog-react-native';
import type { FunctionReturnType } from 'convex/server';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { isConvexConfigured } from '@/utils/convex';
import {
  clearAttendanceCache,
  forgetAttendanceSummary,
  getCachedAttendanceSummary,
  rememberAttendanceSummary,
} from '../utils/attendance-cache';

export type AttendanceSummary = NonNullable<
  FunctionReturnType<typeof api.eventAttendance.getSummary>
>;
export type Attendee = AttendanceSummary['preview'][number];

/**
 * Mantém a lista de eventos confirmados pelo usuário quente no cache do Convex
 * (montar uma vez em `app/(app)/_layout.tsx`) e limpa o cache local ao sair da conta.
 */
export const useMyAttendanceSync = () => {
  const { isAuthenticated } = useConvexAuth();
  useQuery(api.eventAttendance.getMyStatus, isConvexConfigured && isAuthenticated ? {} : 'skip');

  useEffect(() => {
    if (!isAuthenticated) clearAttendanceCache();
  }, [isAuthenticated]);
};

/**
 * Presença no evento: resumo em tempo real e a mutation com atualização otimista
 * (o botão e o total mudam na hora; o servidor corrige se algo falhar).
 *
 * Usa `getMyStatus` (já quente na raiz do app) + cache local do resumo para que o
 * botão abra ativo desde o primeiro quadro, sem esperar `getSummary` completar.
 */
export const useEventAttendance = (eventId: string | undefined) => {
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  const posthog = usePostHog();
  const enabled = isConvexConfigured && isAuthenticated && !!eventId;
  const myStatus = useQuery(
    api.eventAttendance.getMyStatus,
    isConvexConfigured && isAuthenticated ? {} : 'skip'
  );
  const liveSummary = useQuery(
    api.eventAttendance.getSummary,
    enabled ? { eventId: eventId! } : 'skip'
  );
  const cached = useMemo(
    () => (enabled ? getCachedAttendanceSummary(eventId) : undefined),
    [enabled, eventId]
  );

  useEffect(() => {
    if (!enabled || !eventId) return;
    if (liveSummary) rememberAttendanceSummary(eventId, liveSummary);
    else if (liveSummary === null) forgetAttendanceSummary(eventId);
  }, [enabled, eventId, liveSummary]);

  const setAttending = useMutation(api.eventAttendance.setAttending).withOptimisticUpdate(
    (store, args) => {
      const currentStatus = store.getQuery(api.eventAttendance.getMyStatus, {});
      if (currentStatus) {
        const has = currentStatus.eventIds.includes(args.eventId);
        const nextIds = args.attending
          ? has
            ? currentStatus.eventIds
            : [...currentStatus.eventIds, args.eventId]
          : currentStatus.eventIds.filter((id) => id !== args.eventId);
        store.setQuery(
          api.eventAttendance.getMyStatus,
          {},
          {
            eventIds: nextIds,
            needsNotice: args.attending ? false : currentStatus.needsNotice,
          }
        );
      }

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

  // `undefined` = carregando (vale o cache); `null` = servidor recusou/evento sumiu.
  const summary = enabled ? (liveSummary !== undefined ? liveSummary : (cached ?? null)) : null;
  const attending = liveSummary
    ? liveSummary.attending
    : myStatus
      ? myStatus.eventIds.includes(eventId as Id<'events'>)
      : (cached?.attending ?? false);
  const needsNotice = liveSummary
    ? liveSummary.needsNotice
    : myStatus
      ? myStatus.needsNotice
      : (cached?.needsNotice ?? false);
  const canAct =
    enabled &&
    (liveSummary !== undefined
      ? liveSummary !== null
      : (myStatus !== undefined && myStatus !== null) || Boolean(cached));

  return {
    /** Sem login (ou sem Convex) a presença não aparece. */
    enabled,
    summary,
    attending,
    needsNotice,
    /** Já sabe se o usuário vai e se precisa do aviso: botão liberado sem esperar `getSummary`. */
    canAct,
    /** Inclui o login ainda resolvendo, para não piscar o estado de "sem login". */
    isLoading:
      (isConvexConfigured && authLoading) || (enabled && liveSummary === undefined && !cached),
    // Conta no toque: offline a mutation fica na fila e o PostHog também guarda o evento.
    setAttending: (attendingValue: boolean, acknowledgeNotice?: boolean) => {
      posthog.capture('event_attendance_set', { attending: attendingValue });
      return setAttending({
        eventId: eventId as Id<'events'>,
        attending: attendingValue,
        acknowledgeNotice,
      });
    },
  };
};

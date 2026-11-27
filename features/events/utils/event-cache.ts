import type { Event } from '@/types';

/**
 * Últimos eventos que o app já recebeu (listas, carrossel da Home, salvos, detalhe).
 * O Convex guarda resultado por query + args, então `getById` começa vazio mesmo com o
 * evento na lista; o detalhe abre com o daqui e o `getById` assume quando chega.
 * Todas as queries usam o mesmo `serializeEvent`, então o objeto é o mesmo do detalhe.
 */
const MAX_CACHED_EVENTS = 150;
const cache = new Map<string, Event>();

export const getCachedEvent = (id: string | undefined) => (id ? cache.get(id) : undefined);

export const rememberEvents = (events: readonly Event[] | null | undefined) => {
  if (!events) return;
  for (const event of events) {
    // delete + set põe no fim: a ordem do Map vira a ordem de uso.
    cache.delete(event.id);
    cache.set(event.id, event);
  }
  while (cache.size > MAX_CACHED_EVENTS) {
    cache.delete(cache.keys().next().value!);
  }
};

/** O servidor disse que o evento não existe mais (removido ou recusado). */
export const forgetEvent = (id: string) => {
  cache.delete(id);
};

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery as useConvexQuery } from 'convex/react';
import { MMKV } from 'react-native-mmkv';
import { api } from '@/convex/_generated/api';
import { isConvexConfigured } from '@/utils/convex';
import { useIsOffline } from '@/utils/use-is-offline';
import type { Menu } from '@/types';
import { isMenuOutdated } from '../utils/menu';
import { useMenuRestaurant } from './use-menu-restaurant';

/** Sem resposta do Convex depois disso, a tela sai do esqueleto (erro ou cópia salva). */
const STALL_MS = 9000;

// Último cardápio recebido por RU: sem conexão, o aluno ainda vê a semana que já tinha.
const storage = new MMKV({ id: 'menu-cache' });
type CacheEntry = { menu: Menu | null };

const readCache = (key: string): CacheEntry | null => {
  try {
    const raw = storage.getString(key);
    return raw ? (JSON.parse(raw) as CacheEntry) : null;
  } catch {
    return null;
  }
};

// Home, RU e widget usam o hook ao mesmo tempo: só grava quando o cardápio mudou de fato.
const lastWritten = new Map<string, string>();

const writeCache = (key: string, menu: Menu | null) => {
  try {
    const json = JSON.stringify({ menu } satisfies CacheEntry);
    if ((lastWritten.get(key) ?? storage.getString(key)) === json) {
      lastWritten.set(key, json);
      return;
    }
    storage.set(key, json);
    lastWritten.set(key, json);
  } catch {
    // cache é só conveniência
  }
};

export const useMenu = () => {
  const { selectedKey } = useMenuRestaurant();
  const shouldQuery = isConvexConfigured && !!selectedKey;
  const offline = useIsOffline();

  const result = useConvexQuery(
    api.menus.getByRestaurant,
    shouldQuery ? { restaurantKey: selectedKey! } : 'skip'
  );
  const waiting = shouldQuery && result === undefined;

  const cached = useMemo(() => (selectedKey ? readCache(selectedKey) : null), [selectedKey]);

  useEffect(() => {
    if (!selectedKey || result === undefined) return;
    writeCache(selectedKey, result as Menu | null);
  }, [selectedKey, result]);

  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    setTimedOut(false);
    if (!waiting) return;
    const timer = setTimeout(() => setTimedOut(true), STALL_MS);
    return () => clearTimeout(timer);
  }, [waiting, selectedKey]);
  const stalled = waiting && (offline || timedOut);

  // A cópia salva entra na hora se ainda vale; vencida, só quando a rede não responde.
  const fallback =
    waiting && cached && (stalled || (cached.menu && !isMenuOutdated(cached.menu))) ? cached : null;
  const data = (result ?? fallback?.menu ?? undefined) as Menu | undefined;
  const hasData = !waiting || !!fallback;

  // Convex queries são reativas em tempo real; mantemos `refetch` como no-op
  // para preservar a interface de pull-to-refresh / foco usada pelas telas.
  const refetch = useCallback(async () => {}, []);
  const error = useMemo(
    () => (stalled && !hasData ? new Error('menu: sem resposta do servidor') : null),
    [stalled, hasData]
  );

  return {
    data,
    isLoading: waiting && !hasData && !stalled,
    error,
    refetch,
  };
};

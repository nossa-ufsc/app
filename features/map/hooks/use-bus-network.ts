import { useEffect, useMemo, useState } from 'react';
import { useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { File, Paths } from 'expo-file-system';

import { api } from '@/convex/_generated/api';
import type { Campus } from '@/types';
import { convex, isConvexConfigured } from '@/utils/convex';

type BusNetwork = NonNullable<FunctionReturnType<typeof api.busNetworks.getByCampus>>;
type CacheEntry = { version: number; network: BusNetwork };

// O documento pode passar de 500 KB: fica em arquivo, não no MMKV.
const cacheFile = (campus: Campus) => new File(Paths.document, `bus-network-${campus}.json`);

function readCache(campus: Campus): CacheEntry | null {
  try {
    const file = cacheFile(campus);
    return file.exists ? (JSON.parse(file.textSync()) as CacheEntry) : null;
  } catch {
    return null;
  }
}

/**
 * Linhas, horários e pontos de ônibus do campus (pipeline nossa-ufsc/onibus-ufsc).
 * Assina só a versão (`updatedAt`) e guarda a rede em disco; baixa de novo apenas quando muda.
 */
export function useBusNetwork(campus: Campus | null) {
  const enabled = isConvexConfigured && !!campus;
  const version = useQuery(api.busNetworks.getVersion, enabled ? { campus: campus! } : 'skip');

  const stored = useMemo(() => (enabled ? readCache(campus!) : null), [enabled, campus]);
  const [fetched, setFetched] = useState<{ campus: Campus; entry: CacheEntry } | null>(null);
  const entry = fetched && fetched.campus === campus ? fetched.entry : stored;

  useEffect(() => {
    if (!enabled || version == null || entry?.version === version) return;
    let cancelled = false;
    convex
      .query(api.busNetworks.getByCampus, { campus: campus! })
      .then((network) => {
        if (cancelled || !network) return;
        const next = { version, network };
        setFetched({ campus: campus!, entry: next });
        cacheFile(campus!)
          .write(JSON.stringify(next))
          .catch(() => {});
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [enabled, campus, version, entry?.version]);

  // `null` = o campus não tem rede publicada; `undefined` (carregando/offline) usa o cache.
  if (!enabled || version === null) return null;
  return entry?.network ?? null;
}

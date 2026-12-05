import { useEffect, useMemo } from 'react';
import { useConvexAuth, useQuery } from 'convex/react';
import {
  getFunctionName,
  type FunctionArgs,
  type FunctionReference,
  type FunctionReturnType,
} from 'convex/server';
import { createEncryptedMMKV } from './encrypted-mmkv';

const snapshots = createEncryptedMMKV('query-snapshots');

/**
 * `useQuery` de uma query que precisa de login, guardando a última resposta no
 * aparelho. Enquanto a resposta nova não chega (tela abrindo, auth da Convex
 * ainda carregando), devolve a guardada, então a tela já abre com o mesmo
 * formato da última vez em vez de montar seção por seção.
 *
 * Só para respostas pequenas (resumos e prévias), não para listas paginadas.
 */
export function useCachedQuery<Query extends FunctionReference<'query'>>(
  query: Query,
  args: FunctionArgs<Query> | 'skip'
): FunctionReturnType<Query> | undefined {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const live = useQuery(
    query,
    ...((isAuthenticated && args !== 'skip' ? [args] : ['skip']) as [FunctionArgs<Query>])
  );
  const key = args === 'skip' ? null : `${getFunctionName(query)}:${JSON.stringify(args)}`;

  useEffect(() => {
    if (key && live !== undefined) snapshots.set(key, JSON.stringify(live));
  }, [key, live]);

  const cached = useMemo(() => {
    if (!key) return undefined;
    const raw = snapshots.getString(key);
    if (!raw) return undefined;
    try {
      return JSON.parse(raw) as FunctionReturnType<Query>;
    } catch {
      return undefined;
    }
  }, [key]);

  // Sem login não há o que mostrar, nem do cache.
  if (!isAuthenticated && !isLoading) return undefined;
  return live !== undefined ? live : cached;
}

/** Apaga as respostas guardadas (ao sair da conta, para não vazarem para outra). */
export const clearCachedQueries = () => snapshots.clearAll();

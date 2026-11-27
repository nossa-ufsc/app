import { useEffect } from 'react';
import { useConvexAuth, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import type { Campus } from '@/types';
import { isConvexConfigured } from './convex';
import { useEnvironmentStore } from './use-environment-store';

/**
 * Traz o campus de vínculo do servidor (definido pelo CAGR) para o store. Cobre quem já
 * estava logado antes dele existir e quem mudou de campus sem logar de novo.
 *
 * Montar uma única vez, dentro dos providers (app/(app)/_layout.tsx).
 */
export const useHomeCampusSync = () => {
  const { isAuthenticated } = useConvexAuth();
  const me = useQuery(api.users.me, isConvexConfigured && isAuthenticated ? {} : 'skip');
  const setHomeCampus = useEnvironmentStore((state) => state.setHomeCampus);
  const campus = me?.campus as Campus | null | undefined;

  useEffect(() => {
    if (campus) setHomeCampus(campus);
  }, [campus, setHomeCampus]);
};

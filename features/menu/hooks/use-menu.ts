import { useCallback } from 'react';
import { useQuery as useConvexQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { isConvexConfigured } from '@/utils/convex';
import type { Menu } from '@/types';
import { useMenuRestaurant } from './use-menu-restaurant';

export const useMenu = () => {
  const { selectedKey } = useMenuRestaurant();
  const shouldQuery = isConvexConfigured && !!selectedKey;

  const result = useConvexQuery(
    api.menus.getByRestaurant,
    shouldQuery ? { restaurantKey: selectedKey! } : 'skip'
  );

  // Convex queries são reativas em tempo real; mantemos `refetch` como no-op
  // para preservar a interface de pull-to-refresh / foco usada pelas telas.
  const refetch = useCallback(async () => {}, []);

  return {
    data: (result ?? undefined) as Menu | undefined,
    isLoading: shouldQuery && result === undefined,
    error: null as Error | null,
    refetch,
  };
};

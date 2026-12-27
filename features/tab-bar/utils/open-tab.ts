import { router, type Href } from 'expo-router';

import type { AppTab } from '@/types';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { resolveTabs, TAB_ROUTES } from './tabs';

/** Mesmo conteúdo da aba, como tela empilhada, para quando ela não está na barra. */
const STACK_ROUTES = {
  community: '/forum',
  events: '/events-list',
  menu: '/menu',
} as const satisfies Partial<Record<AppTab, string>>;

/**
 * Leva de uma aba a outra. Com ela fora da barra, o navegador de abas cairia na primeira aba: aí
 * abre a versão empilhada. De uma tela já empilhada, use direto a rota da tela: ir para uma aba
 * dali empilharia uma segunda barra inteira.
 */
export const openTab = (tab: keyof typeof STACK_ROUTES) => {
  const inBar = resolveTabs(useEnvironmentStore.getState().tabs).includes(tab);
  router.push((inBar ? TAB_ROUTES[tab] : STACK_ROUTES[tab]) as Href);
};

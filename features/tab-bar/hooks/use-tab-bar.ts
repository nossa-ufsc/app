import { useCallback, useEffect, useMemo, useState } from 'react';
import { BackHandler, Platform } from 'react-native';
import { useFocusEffect, useNavigation } from 'expo-router';
import { useRoute } from 'expo-router/react-navigation';
import { create } from 'zustand';

import type { AppTab } from '@/types';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { resolveMainTab, resolveTabs, tabRouteName } from '../utils/tabs';

/** Ligado enquanto a tela de personalizar está aberta. */
const useEditingStore = create<{ editing: boolean }>(() => ({ editing: false }));

/** Segura a barra como está enquanto quem chama estiver na tela. */
export const useHoldTabBar = () => {
  useEffect(() => {
    useEditingStore.setState({ editing: true });
    return () => useEditingStore.setState({ editing: false });
  }, []);
};

/** As abas salvas e a principal, já válidas. */
export const useSavedTabs = () => {
  const savedTabs = useEnvironmentStore((state) => state.tabs);
  const savedMain = useEnvironmentStore((state) => state.mainTab);
  const tabs = useMemo(() => resolveTabs(savedTabs), [savedTabs]);
  return { tabs, mainTab: resolveMainTab(savedMain, tabs) };
};

type Navigation = {
  getState: () => { routes: { key: string; state?: TabsState }[] } | undefined;
  dispatch: (action: { type: string; payload: object; target?: string }) => void;
};
type TabsState = { key?: string; index?: number; routes: { name: string }[] };

const getFocusedTab = (state: TabsState | undefined) =>
  state && state.routes[state.index ?? state.routes.length - 1]?.name;

/**
 * Abas que o navegador deve desenhar. Qualquer mudança nelas remonta todas as abas, então a barra
 * só troca quando a pessoa sai da tela de personalizar, não a cada toque.
 */
export const useTabBar = () => {
  const navigation = useNavigation() as unknown as Navigation;
  // Pela chave, não pelo nome: pode haver mais de uma barra na pilha.
  const { key: routeKey } = useRoute();
  const editing = useEditingStore((state) => state.editing);
  const { tabs, mainTab } = useSavedTabs();
  const [applied, setApplied] = useState<AppTab[]>(tabs);

  const getTabsState = useCallback(
    () => navigation.getState()?.routes.find((route) => route.key === routeKey)?.state,
    [navigation, routeKey]
  );

  const jumpToMain = useCallback(() => {
    const state = getTabsState();
    if (!state?.key) return;
    navigation.dispatch({
      type: 'JUMP_TO',
      payload: { name: tabRouteName(mainTab) },
      target: state.key,
    });
  }, [navigation, getTabsState, mainTab]);

  useEffect(() => {
    if (editing || applied.join() === tabs.join()) return;
    // A aba que estava aberta saiu da barra: vai para a principal antes de ela sumir.
    const focused = getFocusedTab(getTabsState());
    if (focused && !tabs.some((tab) => tabRouteName(tab) === focused)) jumpToMain();
    setApplied(tabs);
  }, [editing, applied, tabs, getTabsState, jumpToMain]);

  // O navegador só sabe voltar para a primeira aba (a inicial dele é fixa no código). No Android,
  // o voltar leva à principal e, nela, sai do app.
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        const focused = getFocusedTab(getTabsState());
        if (!focused || focused === tabRouteName(mainTab)) return false;
        jumpToMain();
        return true;
      });
      return () => subscription.remove();
    }, [getTabsState, mainTab, jumpToMain])
  );

  return applied;
};

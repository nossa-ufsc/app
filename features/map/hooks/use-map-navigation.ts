import * as Haptics from 'expo-haptics';
import { useCallback, useReducer, useRef } from 'react';
import { Keyboard } from 'react-native';

import type { SearchFieldRef } from '../components/top-bar/search-field';
import type { MapMode, MapPlace, RouteField } from '../types';

export interface MapNavigationState {
  mode: MapMode;
  /** Campo da rota sendo escolhido pela busca (o próximo lugar tocado vai para ele). */
  picking: RouteField | null;
  searchOpen: boolean;
  query: string;
  /** Linha escolhida no card do ponto de ônibus. */
  activeLine: string | null;
}

type Action =
  | { type: 'pick'; place: MapPlace | null }
  | { type: 'startRoute'; from: MapPlace | null; to: MapPlace | null }
  | { type: 'editRouteField'; field: RouteField }
  | { type: 'goHome' }
  | { type: 'openSearch' }
  | { type: 'setQuery'; query: string }
  | { type: 'toggleLine'; code: string };

const INITIAL: MapNavigationState = {
  mode: { kind: 'home' },
  picking: null,
  searchOpen: false,
  query: '',
  activeLine: null,
};

const closedSearch = { searchOpen: false, query: '' } as const;

export function mapNavigationReducer(s: MapNavigationState, a: Action): MapNavigationState {
  switch (a.type) {
    case 'pick': {
      // escolhendo origem/destino: o lugar vai para o campo da rota
      if (s.picking) {
        if (!a.place) return { ...s, ...closedSearch };
        const mode: MapMode =
          s.mode.kind === 'route'
            ? { ...s.mode, [s.picking]: a.place }
            : { kind: 'route', from: null, to: null, [s.picking]: a.place };
        return { ...s, ...closedSearch, mode, picking: null };
      }
      // toque no vazio fecha o lugar aberto (a rota continua)
      const mode: MapMode = a.place
        ? { kind: 'place', place: a.place }
        : s.mode.kind === 'place'
          ? { kind: 'home' }
          : s.mode;
      return { ...s, ...closedSearch, mode, activeLine: null };
    }
    case 'startRoute': {
      const missing: RouteField | null = !a.from ? 'from' : !a.to ? 'to' : null;
      return {
        ...s,
        mode: { kind: 'route', from: a.from, to: a.to },
        picking: missing,
        searchOpen: missing ? true : s.searchOpen,
      };
    }
    case 'editRouteField':
      return { ...s, picking: a.field, searchOpen: true };
    case 'goHome':
      return { ...INITIAL };
    case 'openSearch':
      return { ...s, searchOpen: true };
    case 'setQuery':
      return { ...s, query: a.query };
    case 'toggleLine':
      return { ...s, activeLine: s.activeLine === a.code ? null : a.code };
  }
}

/**
 * Navegação da tela do mapa: lugar aberto, montagem da rota (campos de origem/destino pela busca),
 * busca e linha em destaque. As transições são puras (`mapNavigationReducer`); aqui ficam só os
 * efeitos de tela (teclado, foco da busca, vibração, câmera). As ações são estáveis.
 */
export function useMapNavigation({ me, onHome }: { me: MapPlace | null; onHome: () => void }) {
  const [state, dispatch] = useReducer(mapNavigationReducer, INITIAL);
  const searchRef = useRef<SearchFieldRef>(null);
  // últimos valores para as ações estáveis (o mapa DOM guarda o callback de seleção)
  const latest = useRef({ state, me, onHome });
  latest.current = { state, me, onHome };

  const focusSearch = useCallback(() => {
    setTimeout(() => searchRef.current?.focus(), 50);
  }, []);

  const pick = useCallback((place: MapPlace | null) => {
    Keyboard.dismiss();
    if (place && !latest.current.state.picking) Haptics.selectionAsync();
    dispatch({ type: 'pick', place });
  }, []);

  const startRoute = useCallback(
    (to: MapPlace | null, from: MapPlace | null = latest.current.me) => {
      dispatch({ type: 'startRoute', from, to });
      if (!from || !to) focusSearch();
    },
    [focusSearch]
  );

  const editRouteField = useCallback(
    (field: RouteField) => {
      dispatch({ type: 'editRouteField', field });
      focusSearch();
    },
    [focusSearch]
  );

  const goHome = useCallback(() => {
    Keyboard.dismiss();
    dispatch({ type: 'goHome' });
    latest.current.onHome();
  }, []);

  const openSearch = useCallback(() => dispatch({ type: 'openSearch' }), []);
  const setQuery = useCallback((query: string) => dispatch({ type: 'setQuery', query }), []);
  const toggleLine = useCallback((code: string) => dispatch({ type: 'toggleLine', code }), []);

  return {
    ...state,
    searchRef,
    pick,
    startRoute,
    editRouteField,
    goHome,
    openSearch,
    setQuery,
    toggleLine,
  };
}

import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { usePostHog } from 'posthog-react-native';
import { AppState } from 'react-native';

import type { MapPlace, MapReadyInfo } from '../types';

/** Prazo para a WebView dizer "pronto" ou "erro" com a aba visível (evita spinner eterno). */
const LOAD_TIMEOUT_MS = 30_000;

/** `'timeout'` (prazo estourado) ou a mensagem de erro do motor. */
export type MapLoadError = string;

/**
 * Ciclo de vida do mapa DOM: lugares recebidos no "pronto", erro do motor ou estouro de prazo, e
 * se a tela está ativa (aba em foco + app em primeiro plano).
 */
export function useMapLoading() {
  const [places, setPlaces] = useState<MapPlace[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<MapLoadError | null>(null);
  const [focused, setFocused] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setAppActive(s === 'active'));
    return () => sub.remove();
  }, []);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, [])
  );

  // Só conta tempo com o app em primeiro plano: diálogo do sistema (permissão de localização)
  // pausa o app e antes estourava o prazo com o mapa quase pronto.
  useEffect(() => {
    if (!focused || ready || error) return;
    let elapsed = 0;
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      elapsed += 1000;
      if (elapsed >= LOAD_TIMEOUT_MS) setError('timeout');
    }, 1000);
    return () => clearInterval(timer);
  }, [focused, ready, error]);

  const onReady = useCallback((info: MapReadyInfo) => {
    setPlaces(info.places);
    setReady(true);
  }, []);
  // o console não vai para o PostHog (autocapture.console vazio): falhas do motor vão explícitas
  const posthog = usePostHog();
  const onError = useCallback(
    (message: string) => {
      console.warn('[map] engine error:', message);
      posthog.capture('map_engine_error', { message });
      setError(message);
    },
    [posthog]
  );
  const onIssue = useCallback(
    (kind: string, detail: string | null) => {
      console.warn('[map] engine issue:', kind, detail ?? '');
      posthog.capture('map_engine_recovery', { kind, detail });
    },
    [posthog]
  );

  return {
    places,
    ready,
    error,
    focused,
    active: focused && appActive,
    onReady,
    onError,
    onIssue,
  };
}

import { useCallback, useEffect, useMemo, useState } from 'react';

import type { CameraCommandInput, MapMode, RouteResult } from '../types';

/**
 * Rota a pé do modo rota: o pedido (ids de origem e destino) vai ao mapa e o resultado volta por
 * `onRoute`. Sem os dois lados escolhidos não há pedido nem rota.
 */
export function useWalkingRoute(mode: MapMode) {
  const [route, setRoute] = useState<RouteResult | null>(null);

  const from = mode.kind === 'route' ? (mode.from?.id ?? null) : null;
  const to = mode.kind === 'route' ? (mode.to?.id ?? null) : null;
  const request = useMemo(() => (from && to ? { from, to } : null), [from, to]);

  useEffect(() => {
    if (!request) setRoute(null);
  }, [request]);

  const onRoute = useCallback((r: RouteResult | null) => setRoute(r), []);
  return { request, route, computing: !!request && !route, onRoute };
}

/** Com a rota aberta, o card mudar de altura (recolheu/abriu) reenquadra o percurso no espaço livre. */
export function useRouteRefit(
  hasRoute: boolean,
  bottomInset: number,
  sendCamera: (c: CameraCommandInput) => void
) {
  useEffect(() => {
    if (hasRoute) sendCamera({ type: 'refit' });
  }, [bottomInset, hasRoute, sendCamera]);
}

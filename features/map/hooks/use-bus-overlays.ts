import { useEffect, useMemo, type RefObject } from 'react';

import type { CampusMap3DHandle } from '../dom/campus-map-3d';
import type { CampusMapUnit, MapFilter, XY } from '../types';
import { linePolylines, linesByStop, pontoIdOf, stopsForMap, type BusNetwork } from '../utils/bus';

// vazio estável: [] novo a cada render pareceria mudança e reenviaria o desenho das linhas
const NONE: XY[][] = [];
const NO_LINES = new Map<string, string[]>();

/**
 * Camada de ônibus do mapa: pontos oficiais, corredores de todas as linhas (filtro "ônibus") e o
 * trajeto da linha escolhida no ponto selecionado. Os dados grandes vão pelo ref do mapa, cada um só quando muda (não
 * a cada envio de props), e de novo sempre que a ponte é refeita.
 */
export function useBusOverlays({
  network,
  bbox,
  filter,
  selectedStopId,
  activeLine,
  map,
  bridgeVersion,
}: {
  network: BusNetwork | null;
  bbox: CampusMapUnit['bbox'];
  filter: MapFilter;
  /** Pelo id: o mesmo ponto re-selecionado (objeto novo) não redesenha nem reenvia as linhas. */
  selectedStopId: string | null;
  /** Linha escolhida no card do ponto; sem ela o mapa não destaca trajeto nenhum. */
  activeLine: string | null;
  map: RefObject<CampusMap3DHandle | null>;
  bridgeVersion: number;
}) {
  const stops = useMemo(() => (network ? stopsForMap(network, bbox) : null), [network, bbox]);
  const stopLines = useMemo(() => (network ? linesByStop(network) : NO_LINES), [network]);
  const lineNames = useMemo(
    () => Object.fromEntries((network?.linhas ?? []).map((l) => [l.codigo, l.nome])),
    [network]
  );
  const corridors = useMemo(
    () => (filter === 'stop' && network ? linePolylines(network, bbox) : NONE),
    [filter, network, bbox]
  );
  // ponto aberto sozinho não desenha nada (todas as linhas juntas viram um emaranhado); ao
  // escolher uma linha no card, aparece só o trajeto dela que passa nesse ponto
  const highlight = useMemo(() => {
    if (!selectedStopId || !activeLine || !network) return NONE;
    return linePolylines(network, bbox, [activeLine], pontoIdOf(selectedStopId));
  }, [selectedStopId, network, activeLine, bbox]);

  useEffect(() => {
    if (bridgeVersion && stops) map.current?.setStops?.(stops);
  }, [map, bridgeVersion, stops]);
  useEffect(() => {
    if (bridgeVersion) map.current?.setCorridors?.(corridors);
  }, [map, bridgeVersion, corridors]);
  useEffect(() => {
    if (bridgeVersion) map.current?.setHighlight?.(highlight);
  }, [map, bridgeVersion, highlight]);

  return { stopLines, lineNames, sourceDate: network?.coletadoEm ?? null };
}

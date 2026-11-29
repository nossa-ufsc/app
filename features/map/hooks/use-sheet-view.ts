import { useMemo } from 'react';

import type { MapFilter, MapMode, MapPlace, RouteResult, WalkEta } from '../types';
import {
  departuresByLine,
  formatClockMin,
  nearbyStops,
  pontoIdOf,
  type BusNetwork,
  type LineDepartures,
  type NearbyStop,
} from '../utils/bus';
import { classArrivalSlack, type NextClass } from '../utils/next-class';

/** Passagens por linha mostradas no card do ponto. */
const ARRIVALS_PER_LINE = 2;

/**
 * O que o card de baixo mostra, já com os dados prontos. Um caso por estado da tela; `null` = sem
 * card (nada selecionado e sem aula hoje: o mapa usa a tela toda).
 */
export type SheetView =
  | {
      kind: 'route';
      from: MapPlace | null;
      to: MapPlace | null;
      route: RouteResult | null;
      computing: boolean;
      arriveAt: string | null;
      /** Chega antes/depois do início da aula (rota de "você" até a próxima aula). */
      verdict: { early: boolean; minutes: number } | null;
      /** Por que não dá para sair de "você": sem permissão ou fora do campus. */
      originNote: 'locationOff' | 'outsideCampus' | null;
    }
  | {
      kind: 'stop';
      place: MapPlace;
      eta: WalkEta | undefined;
      /** Uma linha por linha de ônibus, as com passagem em breve primeiro. */
      departures: LineDepartures[];
      activeLine: string | null;
      sourceDate: string | null;
    }
  | { kind: 'place'; place: MapPlace; eta: WalkEta | undefined; hasMenu: boolean }
  | {
      kind: 'busStops';
      stops: NearbyStop[];
      soonest: NearbyStop | undefined;
      nearby: boolean;
      sourceDate: string | null;
    }
  | { kind: 'nextClass'; next: NextClass; target: MapPlace | null; eta: WalkEta | undefined };

export function useSheetView({
  mode,
  filter,
  route,
  computingRoute,
  etas,
  next,
  nextTarget,
  me,
  locationDenied,
  stopPlaces,
  network,
  stopLines,
  lineNames,
  activeLine,
  sourceDate,
  now,
}: {
  mode: MapMode;
  filter: MapFilter;
  route: RouteResult | null;
  computingRoute: boolean;
  etas: Record<string, WalkEta>;
  next: NextClass | null;
  nextTarget: MapPlace | null;
  me: MapPlace | null;
  locationDenied: boolean;
  stopPlaces: MapPlace[];
  network: BusNetwork | null;
  stopLines: Map<string, string[]>;
  lineNames: Record<string, string>;
  activeLine: string | null;
  sourceDate: string | null;
  now: Date;
}): SheetView | null {
  // lista do modo ônibus à parte: só depende da rede, dos tempos e do relógio
  const showBusStops = filter === 'stop' && mode.kind === 'home' && stopPlaces.length > 0;
  const busStops = useMemo(
    () => (showBusStops ? nearbyStops(stopPlaces, stopLines, etas, network, now) : null),
    [showBusStops, stopPlaces, stopLines, etas, network, now]
  );

  return useMemo((): SheetView | null => {
    if (mode.kind === 'route') {
      const slack = route
        ? classArrivalSlack(next, nextTarget, mode.from, mode.to, route.minutes, now)
        : null;
      const minuteNow = now.getHours() * 60 + now.getMinutes();
      return {
        kind: 'route',
        from: mode.from,
        to: mode.to,
        route,
        computing: computingRoute,
        arriveAt: route ? formatClockMin(minuteNow + route.minutes) : null,
        verdict: slack === null ? null : { early: slack >= 0, minutes: Math.abs(slack) },
        originNote: !mode.from && !me ? (locationDenied ? 'locationOff' : 'outsideCampus') : null,
      };
    }
    if (mode.kind === 'place' && mode.place.kind === 'stop') {
      const pid = pontoIdOf(mode.place.id);
      return {
        kind: 'stop',
        place: mode.place,
        eta: etas[mode.place.id],
        departures: network
          ? departuresByLine(
              network,
              pid,
              stopLines.get(pid) ?? [],
              lineNames,
              now,
              ARRIVALS_PER_LINE
            )
          : [],
        activeLine,
        sourceDate,
      };
    }
    if (mode.kind === 'place') {
      return {
        kind: 'place',
        place: mode.place,
        eta: etas[mode.place.id],
        hasMenu: mode.place.kind === 'building' && mode.place.short === 'RU',
      };
    }
    if (busStops) {
      return {
        kind: 'busStops',
        stops: busStops.list,
        soonest: busStops.soonest,
        nearby: !!me,
        sourceDate,
      };
    }
    if (next) {
      return {
        kind: 'nextClass',
        next,
        target: nextTarget,
        eta: nextTarget ? etas[nextTarget.id] : undefined,
      };
    }
    return null;
  }, [
    mode,
    route,
    computingRoute,
    etas,
    next,
    nextTarget,
    me,
    locationDenied,
    network,
    stopLines,
    lineNames,
    activeLine,
    sourceDate,
    busStops,
    now,
  ]);
}

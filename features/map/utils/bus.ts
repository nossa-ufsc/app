// Previsão de passagem dos ônibus nos pontos do campus a partir da tabela oficial (saídas dos
// terminais) + o tempo oficial da saída até o ponto (ou, sem ele, a distância percorrida no trajeto).
// É a programação, não tempo real: o app sempre mostra "previsto pela tabela".

import type { FunctionReturnType } from 'convex/server';

import type { api } from '@/convex/_generated/api';
import type { MapPlace, MapStop, WalkEta, XY } from '../types';
import { clipToHalf, makeProjection } from './geo';

export type BusNetwork = NonNullable<FunctionReturnType<typeof api.busNetworks.getByCampus>>;
export type BusLine = BusNetwork['linhas'][number];
type DayType = 'util' | 'sabado' | 'domingo';

/** Velocidade média do ônibus (km/h, com paradas) por faixa do dia. */
function speedKmh(minuteOfDay: number) {
  const h = (minuteOfDay / 60) % 24;
  if (h >= 6.5 && h < 9) return 15;
  if (h >= 16.5 && h < 19.5) return 14;
  if (h >= 22 || h < 6) return 24;
  return 19;
}

const toMin = (hora: string) => {
  const [h, m] = hora.split(':').map(Number);
  // saídas da madrugada (00:05) pertencem ao fim do dia de operação
  return h * 60 + m + (h < 3 ? 1440 : 0);
};

// A tabela é no horário de Brasília, não no fuso do aparelho. O Brasil não tem horário de
// verão desde 2019: UTC−3 fixo, sem depender do Intl com fuso no Hermes.
const SP_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Campos de data/hora de Brasília (lidos com getUTC*). */
const inSaoPaulo = (now: Date) => new Date(now.getTime() - SP_OFFSET_MS);

const iso = (d: Date) =>
  `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;

const dayTypeOf = (day: Date, network: Pick<BusNetwork, 'diasEspeciais'>): DayType => {
  const special = network.diasEspeciais[iso(day)] as DayType | undefined;
  const dow = day.getUTCDay();
  return special ?? (dow === 0 ? 'domingo' : dow === 6 ? 'sabado' : 'util');
};

/**
 * Dia de operação de `now` (antes das 3h ainda é o dia anterior), minutos desde 00:00 dele e o
 * tipo do dia de operação seguinte (de madrugada, as primeiras saídas já são dele).
 */
export function operatingDay(now: Date, network: Pick<BusNetwork, 'diasEspeciais'>) {
  const sp = inSaoPaulo(now);
  const late = sp.getUTCHours() < 3;
  const day = new Date(sp);
  if (late) day.setUTCDate(day.getUTCDate() - 1);
  const next = new Date(day);
  next.setUTCDate(next.getUTCDate() + 1);
  return {
    type: dayTypeOf(day, network),
    nextType: dayTypeOf(next, network),
    minute: sp.getUTCHours() * 60 + sp.getUTCMinutes() + (late ? 1440 : 0),
  };
}

export interface Arrival {
  line: string;
  lineName: string;
  /** Minuto do dia de operação em que o ônibus deve passar. */
  at: number;
  inMinutes: number;
  /** De onde o ônibus saiu (aba da tabela), ex.: "TICEN - Plataforma A - Box 6". */
  origin: string;
  accessible: boolean;
}

type IndexedArrival = Omit<Arrival, 'inMinutes'>;
/** Por ponto → por linha (na ordem da rede) → por tipo de dia: passagens já calculadas e ordenadas. */
type StopIndex = Map<string, { byType: Partial<Record<DayType, IndexedArrival[]>> }[]>;

// Índice por ponto, montado uma vez por rede (o objeto do Convex só muda quando a rede muda):
// a consulta deixa de varrer linhas × trajetos × quadros × saídas a cada render/minuto.
const stopIndexCache = new WeakMap<BusNetwork, StopIndex>();

function stopIndex(network: BusNetwork): StopIndex {
  const cached = stopIndexCache.get(network);
  if (cached) return cached;
  const index: StopIndex = new Map();
  for (const line of network.linhas) {
    const perStop = new Map<string, Partial<Record<DayType, IndexedArrival[]>>>();
    for (const t of line.trajetos) {
      // como antes: só a primeira ocorrência do ponto em cada trajeto
      const seen = new Set<string>();
      for (const p of t.pontos) {
        if (seen.has(p.pontoId)) continue;
        seen.add(p.pontoId);
        let byType = perStop.get(p.pontoId);
        if (!byType) {
          byType = {};
          perStop.set(p.pontoId, byType);
        }
        for (const q of line.quadros) {
          if (!t.origens.includes(q.origem)) continue;
          const dayType = q.tipoDia as DayType;
          const list = byType[dayType] ?? [];
          byType[dayType] = list;
          for (const s of q.saidas) {
            const dep = toMin(s.hora);
            // tempo oficial da operadora quando existe; senão, estimativa pela distância percorrida
            const at =
              dep +
              (p.segundos != null ? p.segundos / 60 : p.distanciaM / ((speedKmh(dep) * 1000) / 60));
            list.push({
              line: line.codigo,
              lineName: line.nome,
              at,
              origin: q.origem,
              accessible: s.acessivel,
            });
          }
        }
      }
    }
    for (const [stopId, byType] of perStop) {
      // sort estável: mesma ordem de desempate da versão que varria tudo
      for (const list of Object.values(byType)) list!.sort((a, b) => a.at - b.at);
      if (!index.has(stopId)) index.set(stopId, []);
      index.get(stopId)!.push({ byType });
    }
  }
  stopIndexCache.set(network, index);
  return index;
}

/** Próximas passagens no ponto, até `perLine` por linha, nas próximas `horizon` horas. */
export function nextArrivals(
  network: BusNetwork,
  stopId: string,
  now: Date,
  perLine = 2,
  horizonMin = 180
): Arrival[] {
  const { type, nextType, minute } = operatingDay(now, network);
  const out: Arrival[] = [];
  const from = minute - 0.5;
  const until = minute + horizonMin;
  for (const { byType } of stopIndex(network).get(stopId) ?? []) {
    // dia de operação atual e, deslocado 24h, o seguinte (02:30 → a saída das 05:00 entra)
    const days: [IndexedArrival[] | undefined, number][] = [
      [byType[type], 0],
      [byType[nextType], 1440],
    ];
    let n = 0;
    for (const [list, shift] of days) {
      if (!list) continue;
      // busca binária da primeira passagem dentro da janela
      let lo = 0;
      let hi = list.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid].at + shift < from) lo = mid + 1;
        else hi = mid;
      }
      for (let i = lo; i < list.length && n < perLine; i++, n++) {
        const a = list[i];
        const at = a.at + shift;
        if (at > until) break;
        out.push({
          line: a.line,
          lineName: a.lineName,
          at,
          inMinutes: Math.max(0, Math.round(at - minute)),
          origin: a.origin,
          accessible: a.accessible,
        });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

export interface LineDepartures {
  line: string;
  lineName: string;
  /** Próximas passagens da linha no ponto (vazio = nenhuma nas próximas horas). */
  arrivals: Arrival[];
}

/**
 * Quadro de partidas do ponto, como nos apps de transporte: uma entrada por linha com as próximas
 * passagens; as que passam antes vêm primeiro e as sem passagem na janela vão para o fim.
 */
export function departuresByLine(
  network: BusNetwork,
  stopId: string,
  lines: string[],
  lineNames: Record<string, string>,
  now: Date,
  perLine = 2
): LineDepartures[] {
  const byLine = new Map<string, Arrival[]>();
  for (const a of nextArrivals(network, stopId, now, perLine)) {
    const list = byLine.get(a.line) ?? [];
    list.push(a);
    byLine.set(a.line, list);
  }
  const rows = lines.map((line) => ({
    line,
    lineName: lineNames[line] ?? '',
    arrivals: byLine.get(line) ?? [],
  }));
  return rows.sort(
    (a, b) =>
      (a.arrivals[0]?.at ?? Infinity) - (b.arrivals[0]?.at ?? Infinity) ||
      lines.indexOf(a.line) - lines.indexOf(b.line)
  );
}

export const formatClockMin = (m: number) => {
  const mm = Math.round(m) % 1440;
  return `${String(Math.floor(mm / 60)).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}`;
};

const linesByStopCache = new WeakMap<BusNetwork, Map<string, string[]>>();

/** Linhas que param em cada ponto (calculado uma vez por rede). */
export function linesByStop(network: BusNetwork) {
  const cached = linesByStopCache.get(network);
  if (cached) return cached;
  const map = new Map<string, Set<string>>();
  for (const l of network.linhas)
    for (const t of l.trajetos)
      for (const p of t.pontos) {
        if (!map.has(p.pontoId)) map.set(p.pontoId, new Set());
        map.get(p.pontoId)!.add(l.codigo);
      }
  const order = (a: string, b: string) => a.length - b.length || a.localeCompare(b);
  const result = new Map([...map].map(([k, v]) => [k, [...v].sort(order)]));
  linesByStopCache.set(network, result);
  return result;
}

/** Pontos oficiais em metros locais do mapa. */
export function stopsForMap(
  network: BusNetwork,
  bbox: [number, number, number, number]
): MapStop[] {
  const { toLocal, half } = makeProjection(bbox);
  const lines = linesByStop(network);
  return (
    network.pontos
      .map((p) => ({
        id: `stop:${p.id}`,
        name: p.nome,
        p: toLocal(p.lat, p.lon),
        lines: lines.get(p.id) ?? [],
      }))
      // a rede é por campus e pode cobrir mais de uma unidade (Blumenau: Salto do Norte e Velha,
      // a 5 km uma da outra): só entram os pontos que caem na maquete desta unidade
      .filter((s) => Math.abs(s.p[0]) <= half[0] - 8 && Math.abs(s.p[1]) <= half[1] - 8)
  );
}

/**
 * Desenho das linhas (todas ou só algumas) cortado ao recorte do mapa. Com `viaStop`, só os
 * trajetos que passam naquele ponto (o sentido que o aluno pega ali, não a volta).
 */
export function linePolylines(
  network: BusNetwork,
  bbox: [number, number, number, number],
  codes?: string[],
  viaStop?: string
): XY[][] {
  const { toLocal, half } = makeProjection(bbox);
  const lines = network.linhas
    .filter((l) => !codes || codes.includes(l.codigo))
    .flatMap((l) =>
      l.trajetos
        .filter((t) => !viaStop || t.pontos.some((p) => p.pontoId === viaStop))
        .map((t) => t.coordenadas.map(([lon, lat]) => toLocal(lat, lon)))
    );
  return clipToHalf(lines, half);
}

export const pontoIdOf = (stopPlaceId: string) => stopPlaceId.replace(/^stop:/, '');

export interface NearbyStop {
  place: MapPlace;
  lines: string[];
  eta: WalkEta | undefined;
  next: Arrival | null;
}

const NEARBY_STOPS = 5;

/**
 * Pontos do modo ônibus: os mais perto a pé (ou com mais linhas, sem localização), um por nome,
 * com a próxima passagem de cada; `soonest` é a passagem mais próxima entre eles.
 */
export function nearbyStops(
  stopPlaces: MapPlace[],
  stopLines: Map<string, string[]>,
  etas: Record<string, WalkEta>,
  network: BusNetwork | null,
  now: Date
): { list: NearbyStop[]; soonest: NearbyStop | undefined } {
  const seen = new Set<string>();
  const list = stopPlaces
    .map((place): NearbyStop => {
      const pid = pontoIdOf(place.id);
      return {
        place,
        lines: stopLines.get(pid) ?? [],
        eta: etas[place.id],
        next: network ? (nextArrivals(network, pid, now, 1)[0] ?? null) : null,
      };
    })
    .filter((x) => x.lines.length || !network)
    .sort((a, b) =>
      a.eta && b.eta ? a.eta.lengthM - b.eta.lengthM : b.lines.length - a.lines.length
    )
    .filter((x) => !seen.has(x.place.name) && !!seen.add(x.place.name))
    .slice(0, NEARBY_STOPS);
  const soonest = list.filter((x) => x.next).sort((a, b) => a.next!.at - b.next!.at)[0];
  return { list, soonest };
}

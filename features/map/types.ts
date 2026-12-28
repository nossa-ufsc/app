import type { Campus } from '@/types';

// ---------------------------------------------------------------------------
// Dados de um campus (gerados pelo pipeline de mapas, importados com
// scripts/import-campus-map.mjs). Geometria em metros, x = leste, y = norte,
// origem no centro do recorte `meta.bbox`.
// ---------------------------------------------------------------------------

export type XY = [number, number];
export type BuildingCategory = 'centro' | 'depto' | 'servico';

export interface CampusBuilding {
  id: string;
  r: XY[];
  /** Altura em metros; 0 = desconhecida (o mapa usa um padrão). */
  h: number;
  /** De onde veio a altura. */
  hs?: 'osm' | 'medida';
  cat?: BuildingCategory;
  short?: string;
  name?: string;
  /** Bloco anexo: rótulo do prédio principal (ex.: "CFH"). */
  parent?: string;
  ent?: { p: XY; e: number; src: 'osm' | 'caminho' | 'estimada' } | null;
}

export interface CampusMapData {
  meta: {
    key: string;
    campus: `${Campus}`;
    nome: string;
    curto: string;
    /** [sul, oeste, norte, leste] */
    bbox: [number, number, number, number];
  };
  half: XY;
  campus: XY[][];
  buildings: CampusBuilding[];
  greens: { r: XY[]; wood: boolean }[];
  water: XY[][];
  rivers: XY[][];
  pitches: XY[][];
  parking: XY[][];
  roads: { k: 'road' | 'street' | 'foot'; p: XY[] }[];
  stops: { p: XY; name: string; lines?: string[] }[];
  /** [x, y, altura, raio da copa] */
  trees?: [number, number, number, number][];
  graph: { n: XY[]; e: [number, number, number, number][]; names: string[] };
  /**
   * Entorno além do recorte, pra o mapa não acabar num vazio no zoom out: só ruas, mata e água,
   * até `m` metros da borda.
   */
  around?: { m: number; road: XY[][]; street: XY[][]; wood: XY[][]; water: XY[][] };
}

export interface CampusMapUnit {
  key: string;
  campus: `${Campus}`;
  name: string;
  shortName: string;
  /** [sul, oeste, norte, leste] — para converter GPS/pontos em metros do mapa. */
  bbox: [number, number, number, number];
}

// ---------------------------------------------------------------------------
// Ponte entre a tela nativa e o mapa (componente DOM). Tudo serializável.
// ---------------------------------------------------------------------------

export type PlaceKind = 'building' | 'stop' | 'poi' | 'me';

/**
 * Tipo de ponto de interesse: dentro de um prédio (lanchonete, banco...), centro comercial perto do
 * campus (`shopping`) ou lugar aberto com nome (`praca`, `esporte`: quadras e campos).
 */
export type PoiType =
  | 'lanchonete'
  | 'cafe'
  | 'restaurante'
  | 'foodtruck'
  | 'banco'
  | 'loja'
  | 'shopping'
  | 'praca'
  | 'esporte';

/**
 * Ponto de interesse cadastrado à mão em `data/pois.ts` (lanchonetes, bancos, lojas). Não vem do
 * pipeline: quando um lugar fecha ou muda, edita-se a lista.
 */
export interface CampusPoi {
  /** Único na unidade; vira o id "poi:<id>" do lugar. */
  id: string;
  type: PoiType;
  name: string;
  /** WGS84 (o mapa converte para metros com o recorte da unidade). */
  lat: number;
  lon: number;
  /** Sigla do prédio onde fica ("CTC"), se estiver dentro de um em destaque. */
  building?: string;
  /** Onde exatamente ("Térreo, ao lado do hall"). */
  where?: string;
  /** Horário em texto livre ("Seg a sex, 7h30 às 21h"). */
  hours?: string;
  /** Palavras extras para a busca ("salgado pastel"). */
  tags?: string;
}

/**
 * Lugar pesquisável/selecionável. `id` de prédio = id OSM ("w123"); ponto = "stop:<id>";
 * ponto de interesse = "poi:<id>".
 */
export interface MapPlace {
  id: string;
  kind: PlaceKind;
  name: string;
  short?: string;
  category?: BuildingCategory;
  /** Bloco anexo de outro prédio em destaque. */
  parent?: string;
  campus?: boolean;
  floors?: number;
  heightM?: number;
  heightSource?: 'osm' | 'medida';
  entranceSource?: 'osm' | 'caminho' | 'estimada';
  /** Só em pontos de interesse. */
  poi?: { type: PoiType; where?: string; hours?: string; tags?: string };
  p: XY;
}

export type MapFilter = 'all' | 'centro' | 'servico' | 'stop';

/** Ponto de ônibus como o mapa precisa (já em metros locais). */
export interface MapStop {
  id: string;
  name: string;
  p: XY;
  lines: string[];
}

export interface RouteStep {
  icon: 'straight' | 'left' | 'right' | 'stairs';
  /** Nome do trecho ("Rua Delfino Conti"), "" = caminho sem nome, "stairs" = escada. */
  way: string;
  turn: 'start' | 'continue' | 'left' | 'right' | 'stairs';
  lengthM: number;
  /** Prédio em destaque perto do fim do trecho (referência para caminhos sem nome). */
  landmark?: string;
}

export interface RouteResult {
  fromId: string;
  toId: string;
  lengthM: number;
  minutes: number;
  stairs: number;
  steps: RouteStep[];
}

/** Comandos de câmera: o `nonce` muda a cada pedido para o mapa reagir mesmo repetindo o tipo. */
export type CameraCommand =
  | { type: 'home'; nonce: number }
  | { type: 'north'; nonce: number }
  | { type: 'tilt'; flat: boolean; nonce: number }
  | { type: 'focus'; p: XY; nonce: number }
  | { type: 'overview'; nonce: number }
  /** Volta para a vista de antes de abrir o lugar/rota (ou a inicial, se não houver). */
  | { type: 'back'; nonce: number }
  /** Reenquadra a rota aberta (ex.: o card mudou de altura). */
  | { type: 'refit'; nonce: number };

export interface MapReadyInfo {
  places: MapPlace[];
}

export interface MapSelectInfo {
  id: string | null;
  /** Caminhada a partir de `origin` (quando informado e houver caminho). */
  walk?: WalkEta | null;
}

/** Caminhada até um lugar, calculada pelo mapa. */
export interface WalkEta {
  lengthM: number;
  minutes: number;
}

// ---------------------------------------------------------------------------
// Estado da tela nativa
// ---------------------------------------------------------------------------

export type RouteField = 'from' | 'to';

/** O que a tela mostra: nada selecionado, um lugar aberto ou a rota entre dois lugares. */
export type MapMode =
  | { kind: 'home' }
  | { kind: 'place'; place: MapPlace }
  | { kind: 'route'; from: MapPlace | null; to: MapPlace | null };

/** Comando de câmera sem o `nonce` (quem envia gera o nonce). */
export type CameraCommandInput = CameraCommand extends infer C
  ? C extends CameraCommand
    ? Omit<C, 'nonce'>
    : never
  : never;

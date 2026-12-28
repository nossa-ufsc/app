// Tipos internos do motor e a interface dele com o componente DOM.

import type * as THREE from 'three';

import type { CampusBuilding, MapPlace, MapStop, RouteResult, XY } from '../../types';
import type { MapQuality } from './quality';

export type FilterGroup = 'centro' | 'servico';
export type DetailKey = 'parapet' | 'base' | 'glass';

export interface Building extends CampusBuilding {
  c: XY;
  area: number;
  campus: boolean;
  floors: number;
  /** lote (mesh unido) onde a geometria do prédio está */
  batch: number;
  /** [primeiro vértice, nº de vértices] do telhado e das paredes dentro do lote */
  roof: [number, number];
  wall: [number, number];
  place?: MapPlace;
}

/**
 * Prédios unidos por aparência: comuns (campus/entorno) e em destaque (por grupo do filtro). Troca
 * de cor do filtro = troca de material do lote; o prédio selecionado ganha uma cópia por cima.
 */
export interface Batch {
  mesh: THREE.Mesh;
  group: FilterGroup | null;
  campus: boolean;
  /** triângulo → índice em `buildings` (toque) */
  owner: Uint16Array;
  details: THREE.Group | null;
}

export interface Label {
  el: HTMLElement;
  place: MapPlace;
  pos: THREE.Vector3;
  prio: number;
  kind: 'centro' | 'depto' | 'servico' | 'stop' | 'poi';
  b?: Building;
  bw: number;
  bh: number;
  capW?: number;
  /** Ponto de interesse que é lugar aberto (praça, quadra): mostra no mapa geral, não em serviços. */
  openArea?: boolean;
  lines?: string[];
  // último estado escrito no DOM (só escreve quando muda)
  shown?: boolean;
  sel?: boolean;
  nocap?: boolean;
  tx?: number;
  ty?: number;
}

export interface EngineCallbacks {
  onSelect: (place: MapPlace | null) => void;
  onRoute: (route: RouteResult | null) => void;
  onEtas: (etas: Record<string, { lengthM: number; minutes: number }>) => void;
  /** Nível de qualidade em uso (inclusive quando o FPS medido rebaixa sozinho). */
  onQuality?: (quality: MapQuality) => void;
  /** Chamado logo após o primeiro quadro desenhado no viewport e rótulos posicionados. */
  onFirstFrame?: () => void;
  /** O contexto WebGL caiu e não voltou a tempo com o mapa ativo. */
  onContextLost?: () => void;
  /**
   * Algo deu errado e o motor se recuperou ou pediu para ser recriado (telemetria):
   * `context-lost`, `context-lost-silent`, `render-error` ou `inactive-touch`.
   */
  onIssue?: (kind: string, detail?: string) => void;
  /** Rumo da câmera (rad, 0 = norte) depois de um voo ou gesto: mantém o slider de girar em dia. */
  onHeading?: (azimuth: number) => void;
}

export interface EngineOptions {
  /** 'auto' (padrão) detecta o aparelho e rebaixa se o FPS ficar baixo ao mexer. */
  quality?: MapQuality | 'auto';
  /** Tema inicial (evita desenhar o 1º quadro no tema errado). */
  dark?: boolean;
  /** Sigla do centro inicial ("CTC") para já abrir enquadrado nele. */
  homeFocus?: string | null;
  /** Recortes iniciais de topo/rodapé da tela nativa. */
  insets?: { top: number; bottom: number };
  /** Pontos oficiais já disponíveis na abertura (evita montar OSM e trocar logo depois). */
  stops?: MapStop[] | null;
  /** "Reduzir movimento" do sistema: câmera sem voo, sem pulsos nem vento. */
  reduceMotion?: boolean;
}

export type LitMaterial = THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;

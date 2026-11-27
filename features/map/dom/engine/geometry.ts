// Geometria em metros do mapa (x leste, y norte) e ajustes de shader comuns a todos os materiais.

import * as THREE from 'three';

import type { XY } from '../../types';

export const toV = (p: XY, y = 0) => new THREE.Vector3(p[0], y, -p[1]);

export function pip(pt: XY, ring: XY[]) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
export const centroid = (r: XY[]): XY => [
  r.reduce((s, p) => s + p[0], 0) / r.length,
  r.reduce((s, p) => s + p[1], 0) / r.length,
];
export const areaOf = (r: XY[]) =>
  Math.abs(
    r.reduce((s, p, i) => {
      const q = r[(i + 1) % r.length];
      return s + p[0] * q[1] - q[0] * p[1];
    }, 0)
  ) / 2;

export const FLOOR = 3.4;
export const BAY = 2.4;
/** Faixa (m) além da área do mapa em que ruas, chão e linhas vão sumindo até o fundo. */
export const EDGE_FADE = 200;

/** Cor por vértice (cinza `k(y)`), multiplicada pela cor do material. */
export function shade(g: THREE.BufferGeometry, k: (y: number) => number) {
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) col.fill(k(pos.getY(i)), i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// ---------------------------------------------------------------------------
// Qualidade (aparelhos fracos degradam só o necessário)

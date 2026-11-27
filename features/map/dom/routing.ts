// Rota a pé sobre o grafo de caminhos do OSM (calçadas, caminhos, ruas, escadas).
// Roda no componente DOM do mapa; nada aqui depende de React Native.

import type { CampusMapData, RouteStep, XY } from '../types';

export const WALK_M_PER_MIN = 76; // ~1,27 m/s
const STAIRS_COST = 1.9; // escada pesa mais no cálculo (tempo e esforço)

type Edge = [to: number, length: number, stairs: number, name: number];

export interface RawRoute {
  path: number[];
  via: [number, number, number][];
}

export class WalkGraph {
  readonly nodes: XY[];
  readonly names: string[];
  private adj: Edge[][];

  constructor(graph: CampusMapData['graph']) {
    this.nodes = graph.n;
    this.names = graph.names;
    this.adj = graph.n.map(() => []);
    for (const [a, b, stairs, name] of graph.e) {
      const L = Math.hypot(graph.n[a][0] - graph.n[b][0], graph.n[a][1] - graph.n[b][1]);
      this.adj[a].push([b, L, stairs, name]);
      this.adj[b].push([a, L, stairs, name]);
    }
  }

  nearest(points: XY[]): number {
    let best = -1;
    let bd = Infinity;
    for (const p of points) {
      for (let i = 0; i < this.nodes.length; i++) {
        if (!this.adj[i].length) continue;
        const d = (this.nodes[i][0] - p[0]) ** 2 + (this.nodes[i][1] - p[1]) ** 2;
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
    }
    return best;
  }

  /** A* com heurística euclidiana e fila de prioridade (heap binária). */
  route(s: number, t: number): RawRoute | null {
    if (s < 0 || t < 0) return null;
    const n = this.nodes.length;
    const g = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const via: [number, number, number][] = [];
    const [tx, ty] = this.nodes[t];
    const h = (i: number) => Math.hypot(this.nodes[i][0] - tx, this.nodes[i][1] - ty);
    const open = new MinHeap();
    open.push(h(s), s);
    g[s] = 0;
    while (open.size) {
      const u = open.pop();
      if (closed[u]) continue; // entrada velha (o nó já saiu com custo menor)
      closed[u] = 1;
      if (u === t) break;
      for (const [v, L, stairs, name] of this.adj[u]) {
        if (closed[v]) continue;
        const cost = g[u] + L * (stairs ? STAIRS_COST : 1);
        if (cost < g[v]) {
          g[v] = cost;
          prev[v] = u;
          via[v] = [L, stairs, name];
          open.push(cost + h(v), v);
        }
      }
    }
    if (prev[t] < 0 && s !== t) return null;
    return { path: this.pathTo(prev, t), via };
  }

  /**
   * Rotas de um ponto para vários destinos numa única busca (Dijkstra, para quando todos os
   * destinos fecham): os tempos da lista de lugares saem de uma vez em vez de N buscas A*.
   */
  routesFrom(s: number, targets: number[]): (RawRoute | null)[] {
    if (s < 0) return targets.map(() => null);
    const n = this.nodes.length;
    const g = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const via: [number, number, number][] = [];
    const want = new Set(targets.filter((t) => t >= 0));
    const open = new MinHeap();
    open.push(0, s);
    g[s] = 0;
    while (open.size && want.size) {
      const u = open.pop();
      if (closed[u]) continue;
      closed[u] = 1;
      want.delete(u);
      for (const [v, L, stairs, name] of this.adj[u]) {
        if (closed[v]) continue;
        const cost = g[u] + L * (stairs ? STAIRS_COST : 1);
        if (cost < g[v]) {
          g[v] = cost;
          prev[v] = u;
          via[v] = [L, stairs, name];
          open.push(cost, v);
        }
      }
    }
    return targets.map((t) =>
      t < 0 || (prev[t] < 0 && t !== s) ? null : { path: this.pathTo(prev, t), via }
    );
  }

  private pathTo(prev: Int32Array, t: number) {
    const path: number[] = [];
    for (let v = t; v !== -1; v = prev[v]) path.push(v);
    return path.reverse();
  }

  stats(r: RawRoute) {
    let length = 0;
    let stairs = 0;
    for (let i = 1; i < r.path.length; i++) {
      const [L, st] = r.via[r.path[i]];
      length += L;
      if (st) stairs++;
    }
    return { length, stairs };
  }

  /**
   * Agrupa o caminho em instruções ("vire à esquerda na Rua …"). Caminhos internos não têm nome no
   * OSM: `landmark` traz o prédio em destaque mais perto do fim do trecho como referência.
   */
  directions(r: RawRoute, landmarkNear: (p: XY) => string | undefined): RouteStep[] {
    type Seg = { way: string; len: number; start: number; end: number; stairs: boolean };
    const segs: Seg[] = [];
    const node = (i: number) => this.nodes[r.path[Math.max(0, Math.min(r.path.length - 1, i))]];
    // ângulo da virada no nó i (graus, + = esquerda): direção média ~30 m antes vs ~30 m depois,
    // para o zigue-zague das calçadas não virar instrução
    const reach = (i: number, dir: 1 | -1, meters: number) => {
      let j = i;
      let d = 0;
      while (j + dir >= 0 && j + dir < r.path.length && d < meters) {
        const a = node(j);
        const b = node(j + dir);
        d += Math.hypot(b[0] - a[0], b[1] - a[1]);
        j += dir;
      }
      return node(j);
    };
    const turnAt = (i: number) => {
      const p0 = reach(i, -1, 30);
      const p1 = node(i);
      const p2 = reach(i, 1, 30);
      const a = [p1[0] - p0[0], p1[1] - p0[1]];
      const b = [p2[0] - p1[0], p2[1] - p1[1]];
      return (Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]) * 180) / Math.PI;
    };
    for (let i = 1; i < r.path.length; i++) {
      const [L, stairs, nm] = r.via[r.path[i]];
      const way = stairs ? 'stairs' : this.names[nm] || '';
      const last = segs[segs.length - 1];
      // caminho sem nome é uma coisa só no OSM: quebra nas viradas fortes para virar instrução
      const sharpTurn = !!last && way === '' && last.len > 45 && Math.abs(turnAt(i - 1)) > 60;
      if (last && last.way === way && !sharpTurn) {
        last.len += L;
        last.end = i;
      } else segs.push({ way, len: L, start: i - 1, end: i, stairs: !!stairs });
    }
    // trechos minúsculos viram parte do anterior
    const merged: Seg[] = [];
    for (const s of segs) {
      const prev = merged[merged.length - 1];
      if (prev && s.len < 30 && !s.stairs) {
        prev.len += s.len;
        prev.end = s.end;
      } else merged.push(s);
    }
    const P = (i: number) => this.nodes[r.path[Math.max(0, Math.min(r.path.length - 1, i))]];
    return merged.map((s, k): RouteStep => {
      const landmark = s.way === '' ? landmarkNear(P(s.end)) : undefined;
      if (s.stairs)
        return { icon: 'stairs', way: 'stairs', turn: 'stairs', lengthM: s.len, landmark };
      if (k === 0) return { icon: 'straight', way: s.way, turn: 'start', lengthM: s.len, landmark };
      const ang = turnAt(s.start);
      if (Math.abs(ang) < 30)
        return { icon: 'straight', way: s.way, turn: 'continue', lengthM: s.len, landmark };
      return ang > 0
        ? { icon: 'left', way: s.way, turn: 'left', lengthM: s.len, landmark }
        : { icon: 'right', way: s.way, turn: 'right', lengthM: s.len, landmark };
    });
  }
}

export const minutesFor = (lengthM: number, stairs = 0) =>
  Math.max(1, Math.round(lengthM / WALK_M_PER_MIN + stairs * 0.15));

/** Heap binária mínima de (chave, nó) em arrays paralelos. */
class MinHeap {
  private k: number[] = [];
  private v: number[] = [];

  get size() {
    return this.k.length;
  }

  push(key: number, val: number) {
    const { k, v } = this;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }

  pop(): number {
    const { k, v } = this;
    const top = v[0];
    const lk = k.pop()!;
    const lv = v.pop()!;
    const n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c];
        v[i] = v[c];
        i = c;
      }
      k[i] = lk;
      v[i] = lv;
    }
    return top;
  }
}

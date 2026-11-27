"""Acha a entrada de um prédio, do dado mais confiável para o menos:

1. 'osm'      — nó entrance=* do OSM encostado no contorno (main ganha de yes)
2. 'caminho'  — ponta de calçada/caminho do OSM que termina no contorno: quem mapeia o
                caminho até a porta deixa a ponta ali
3. 'estimada' — fachada voltada para o caminho de pedestre mais próximo
Devolve {'p': [x, y], 'e': índice da aresta, 'src': ...}.
"""
import math


def _seg_proj(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    L2 = dx * dx + dy * dy or 1e-9
    t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2))
    q = (a[0] + t * dx, a[1] + t * dy)
    return math.dist(p, q), q


def _on_outline(p, ring, tol):
    best = None
    for i in range(len(ring)):
        d, q = _seg_proj(p, ring[i], ring[(i + 1) % len(ring)])
        if d <= tol and (best is None or d < best[0]):
            best = (d, i, q)
    return best


def _inside(p, ring):
    c = False
    for i in range(len(ring)):
        (xi, yi), (xj, yj) = ring[i], ring[i - 1]
        if (yi > p[1]) != (yj > p[1]) and p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi:
            c = not c
    return c


def _nearest(p, pts):
    return min((math.dist(p, q) for q in pts), default=1e9)


def find(ring, ent_nodes, foot_ends, foot_pts, street_pts):
    xs = [p[0] for p in ring]
    ys = [p[1] for p in ring]
    box = (min(xs) - 30, min(ys) - 30, max(xs) + 30, max(ys) + 30)
    near = lambda pts: [q for q in pts if box[0] < q[0] < box[2] and box[1] < q[1] < box[3]]

    # 1. entrada marcada no OSM
    cands = []
    for n in near_nodes(ent_nodes, box):
        hit = _on_outline(n['p'], ring, 2.5)
        if hit:
            cands.append((0 if n['main'] else 1, hit))
    if cands:
        _, (d, i, q) = min(cands, key=lambda c: (c[0], c[1][0]))
        return {'p': [round(q[0], 1), round(q[1], 1)], 'e': i, 'src': 'osm'}

    # 2. calçada que termina encostada no prédio; entre várias, a mais perto de uma rua
    streets = near(street_pts) or street_pts
    hits = [h for h in (_on_outline(e, ring, 3.0) for e in near(foot_ends)) if h]
    if hits:
        d, i, q = min(hits, key=lambda h: _nearest(h[2], streets))
        return {'p': [round(q[0], 1), round(q[1], 1)], 'e': i, 'src': 'caminho'}

    # 3. fachada (>= 6 m) cujo lado de fora fica mais perto de um caminho de pedestre
    paths = near(foot_pts) or near(street_pts) or street_pts
    best = None
    for i in range(len(ring)):
        a, b = ring[i], ring[(i + 1) % len(ring)]
        L = math.dist(a, b)
        if L < 6:
            continue
        mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
        nx, ny = -(b[1] - a[1]) / L, (b[0] - a[0]) / L
        if _inside((mx + nx * 1.5, my + ny * 1.5), ring):
            nx, ny = -nx, -ny
        out = (mx + nx * 4, my + ny * 4)
        score = _nearest(out, paths) - min(L, 40) * 0.15   # fachada maior ganha um pouco
        if best is None or score < best[0]:
            best = (score, i, (mx, my))
    if best:
        _, i, q = best
        return {'p': [round(q[0], 1), round(q[1], 1)], 'e': i, 'src': 'estimada'}
    return None


def near_nodes(nodes, box):
    return [n for n in nodes if box[0] < n['p'][0] < box[2] and box[1] < n['p'][1] < box[3]]

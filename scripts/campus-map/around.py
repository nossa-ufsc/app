"""Entorno do campus: ruas, mata e água além do recorte, só pra o mapa não acabar num vazio no zoom out.

Sem prédio, calçada nem rua de serviço. Tudo em metro inteiro e simplificado, porque só aparece de longe.
"""
import math

# a câmera do app (campus-map-engine.ts) afasta até max(950, 3.4 * R) com a inclinação padrão, e
# nessa vista o chão aparece até ~0,65 dessa distância além do alvo, que anda até a borda do recorte
FADE = 200


def margin(half):
    return round(0.65 * max(950, 3.4 * max(half)) + FADE)


ROAD = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'motorway_link', 'trunk_link', 'primary_link',
        'secondary_link'}
STREET = {'residential', 'living_street', 'unclassified', 'busway', 'tertiary_link'}
HIGHWAYS = '|'.join(sorted(ROAD | STREET))
WOOD = {('natural', 'wood'), ('natural', 'wetland'), ('natural', 'scrub'), ('landuse', 'forest'), ('leisure', 'park'),
        ('leisure', 'nature_reserve')}


def query(box):
    return f"""[out:json][timeout:180];
(
  way["highway"~"^({HIGHWAYS})$"]({box});
  way["natural"~"^(coastline|water|wood|wetland|scrub)$"]({box});
  relation["natural"~"^(water|wood|wetland)$"]({box});
  way["landuse"="forest"]({box}); relation["landuse"="forest"]({box});
  way["leisure"~"^(park|nature_reserve)$"]({box});
);
out geom;"""


def simplify(pts, tol):
    """Douglas-Peucker."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = pts[a], pts[b]
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy)
        worst, at = 0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            d = abs(dx * (py - ay) - dy * (px - ax)) / L if L else math.hypot(px - ax, py - ay)
            if d > worst:
                worst, at = d, i
        if worst > tol:
            keep[at] = True
            stack += [(a, at), (at, b)]
    return [p for p, k in zip(pts, keep) if k]


def clip_segment(a, b, X, Y):
    """Liang-Barsky: o trecho de a→b dentro do retângulo, como (t0, t1), ou None."""
    t0, t1 = 0.0, 1.0
    dx, dy = b[0] - a[0], b[1] - a[1]
    for p, q in ((-dx, a[0] + X), (dx, X - a[0]), (-dy, a[1] + Y), (dy, Y - a[1])):
        if p == 0:
            if q < 0:
                return None
        else:
            t = q / p
            if p < 0:
                t0 = max(t0, t)
            else:
                t1 = min(t1, t)
    return (t0, t1) if t0 < t1 else None


def clip_line(pts, X, Y):
    """Pedaços da linha dentro do retângulo. Cada um: (pontos, entrou pela borda, saiu pela borda)."""
    runs, cur, entered = [], [], False
    for a, b in zip(pts, pts[1:]):
        c = clip_segment(a, b, X, Y)
        if not c:
            continue
        at = lambda t: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
        if c[0] > 0 or not cur:
            cur, entered = [at(c[0])], c[0] > 0
        cur.append(at(c[1]))
        if c[1] < 1:
            runs.append((cur, entered, True))
            cur = []
    if len(cur) > 1:
        runs.append((cur, entered, False))
    return runs


def clip_ring(ring, X, Y):
    """Sutherland-Hodgman contra o retângulo."""
    for axis, sign, lim in ((0, 1, X), (0, -1, X), (1, 1, Y), (1, -1, Y)):
        out = []
        for i, b in enumerate(ring):
            a = ring[i - 1]
            ia, ib = sign * a[axis] <= lim, sign * b[axis] <= lim
            if ia != ib:
                t = (sign * lim - a[axis]) / (b[axis] - a[axis])
                out.append([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
            if ib:
                out.append(b)
        ring = out
        if len(ring) < 3:
            return []
    return ring


def area(r):
    return abs(sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(r, r[1:] + r[:1]))) / 2


def sea(coast, X, Y):
    """Polígonos de mar dentro do retângulo. No OSM a costa é uma linha com a terra à esquerda."""
    chains = [list(c) for c in coast if len(c) > 1]
    joined = True
    while joined:   # emenda os trechos ponta com ponta, mantendo o sentido
        joined = False
        for i, a in enumerate(chains):
            for j, b in enumerate(chains):
                if i != j and a[-1] == b[0]:
                    chains[i] = a + b[1:]
                    chains.pop(j)
                    joined = True
                    break
            if joined:
                break
    runs = [r[0] for c in chains for r in clip_line(c, X, Y) if r[1] and r[2]]

    def along(p):   # distância pela borda, sentido horário a partir do canto noroeste
        x, y = p
        if abs(y - Y) < 1e-6: return x + X
        if abs(x - X) < 1e-6: return 2 * X + (Y - y)
        if abs(y + Y) < 1e-6: return 2 * X + 2 * Y + (X - x)
        return 4 * X + 2 * Y + (y + Y)

    P = 4 * X + 4 * Y
    corners = [(2 * X, [X, Y]), (2 * X + 2 * Y, [X, -Y]), (4 * X + 2 * Y, [-X, -Y]), (P, [-X, Y])]
    polys, left = [], set(range(len(runs)))
    while left:
        first = i = min(left)
        poly = []
        while True:
            left.discard(i)
            poly += runs[i]
            # da saída, segue a borda no sentido horário (mar à direita) até a próxima entrada
            t = along(runs[i][-1])
            nxt = min(range(len(runs)), key=lambda j: (along(runs[j][0]) - t) % P or P)
            gap = (along(runs[nxt][0]) - t) % P or P
            poly += [c for d, c in sorted(((ct - t) % P, c) for ct, c in corners) if d < gap]
            if nxt == first or nxt not in left:
                break
            i = nxt
        if len(poly) > 2:
            polys.append(poly)
    return polys


def build(els, xy, rings_of, half, skip):
    """`skip`: (tipo, id) que o recorte do campus já desenha."""
    m = margin(half)
    X, Y = half[0] + m, half[1] + m
    road, street, wood, water, coast = [], [], [], [], []
    for el in els:
        t = el.get('tags', {})
        if (el['type'], el['id']) in skip:
            continue
        hw = t.get('highway')
        if hw and el['type'] == 'way':
            if t.get('area') == 'yes' or t.get('tunnel') == 'yes':
                continue
            pts = [xy(g['lat'], g['lon']) for g in el['geometry']]
            for run, _, _ in clip_line(pts, X, Y):
                s = [[round(x), round(y)] for x, y in simplify(run, 1.5)]
                if len(s) > 1 and s[0] != s[-1] or len(s) > 2:
                    (road if hw in ROAD else street).append(s)
            continue
        if t.get('natural') == 'coastline':
            coast.append([xy(g['lat'], g['lon']) for g in el['geometry']])
            continue
        kv = next(((k, t[k]) for k in ('leisure', 'landuse', 'natural') if k in t), None)
        target = water if kv == ('natural', 'water') else wood if kv in WOOD else None
        if target is None:
            continue
        for r in rings_of(el):
            r = clip_ring(r[:-1] if r and r[0] == r[-1] else r, X, Y)
            if len(r) > 2 and area(r) > 3000:
                target.append(r)
    water += sea(coast, X, Y)
    ring = lambda r: [[round(x), round(y)] for x, y in simplify(r + r[:1], 4)[:-1]]
    return {'m': m, 'road': road, 'street': street,
            'wood': [q for q in map(ring, wood) if len(q) > 2], 'water': [q for q in map(ring, water) if len(q) > 2]}

"""Converte o extrato OSM de um campus em data-<key>.js (geometria em metros, origem no centro do recorte).

Uso: python3 -I build_data.py <config.json> <osm.json> <saida.js> [--heights h.json] [--trees t.json]
                                 [--around osm-around.json]

config.json:
  key, nome, curto            identificação
  bbox                        [sul, oeste, norte, leste]
  campus (opcional)           ["way/123", "relation/456"] — contorno(s) do campus; sem isso, pega os
                              amenity=university/college com "UFSC"/"Federal de Santa Catarina" no nome
  destaques                   [[tipo, id, categoria, rótulo, nome, (principal)], ...]
                              categoria: centro | depto | servico; `principal` = bloco anexo de outro rótulo
  me (opcional)               [lat, lon] da "sua localização" na demo (padrão: centro do campus)
  aula (opcional)             {code, title, room, time, short} — card "próxima aula" da demo
  extras (opcional)           [{id, name, h, r: [[lat, lon], ...], fonte}] — prédios que ainda não estão no
                              OSM, contornados sobre a imagem Esri; tiram as árvores do raster de baixo deles
"""
import json, math, os, re, sys

ARGS, FLAGS = [], {}
_a = sys.argv[1:]
while _a:
    x = _a.pop(0)
    if x.startswith('--'):
        FLAGS[x[2:]] = _a.pop(0)
    else:
        ARGS.append(x)
CFG = json.load(open(ARGS[0]))
els = json.load(open(ARGS[1]))['elements']
OUT = ARGS[2]

S, W, N, E = CFG['bbox']
LAT0, LON0 = (S + N) / 2, (W + E) / 2
KX, KY = 111320 * math.cos(math.radians(LAT0)), 110540
HALF_W, HALF_H = (E - W) / 2 * KX, (N - S) / 2 * KY


def xy(lat, lon):
    return [round((lon - LON0) * KX, 1), round((lat - LAT0) * KY, 1)]


def inside(p, pad=0):
    return abs(p[0]) <= HALF_W + pad and abs(p[1]) <= HALF_H + pad


FEATURED = {(d[0], int(d[1])): (d[2], d[3], d[4], *(d[5:6])) for d in CFG.get('destaques', [])}
CAMPUS_IDS = {tuple(s.split('/')) for s in CFG.get('campus', [])}
FOOT_OK = {'footway', 'path', 'steps', 'pedestrian', 'corridor', 'service', 'residential', 'living_street',
           'cycleway', 'primary', 'secondary', 'tertiary', 'primary_link', 'secondary_link', 'tertiary_link',
           'unclassified', 'track'}
GREEN = {('leisure', 'park'), ('leisure', 'garden'), ('landuse', 'grass'), ('landuse', 'recreation_ground'),
         ('natural', 'wood'), ('natural', 'wetland'), ('landuse', 'allotments'), ('leisure', 'playground'),
         ('landuse', 'forest'), ('natural', 'scrub'), ('natural', 'grassland'), ('landuse', 'meadow'),
         ('landuse', 'farmland'), ('landuse', 'orchard')}


def join_rings(segs):
    segs = [list(s) for s in segs if s]
    rings = []
    while segs:
        ring = segs.pop(0)
        changed = True
        while ring[0] != ring[-1] and changed:
            changed = False
            for i, s in enumerate(segs):
                if s[0] == ring[-1]: ring += s[1:]
                elif s[-1] == ring[-1]: ring += s[::-1][1:]
                elif s[-1] == ring[0]: ring = s[:-1] + ring
                elif s[0] == ring[0]: ring = s[::-1][:-1] + ring
                else: continue
                segs.pop(i); changed = True; break
        rings.append(ring)
    return rings


def geom_rings(el):
    if el['type'] == 'way':
        return [[xy(g['lat'], g['lon']) for g in el.get('geometry', [])]]
    outers = [[(g['lat'], g['lon']) for g in m['geometry']] for m in el.get('members', [])
              if m.get('role') == 'outer' and m.get('geometry')]
    return [[xy(*p) for p in r] for r in join_rings(outers)]


centroid = lambda r: [sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)]

campus, buildings, greens, water, pitches, parking, roads, rivers, stops = [], [], [], [], [], [], [], [], []
graph_nodes, graph_edges, foot_ends, ent_nodes = {}, [], [], []
UFSC = re.compile(r'UFSC|Federal de Santa Catarina', re.I)

for el in els:
    t = el.get('tags', {})
    key = (el['type'], str(el['id']))
    if key in CAMPUS_IDS or (not CAMPUS_IDS and t.get('amenity') in ('university', 'college') and UFSC.search(t.get('name', '') + ' ' + t.get('operator', ''))):
        campus += [r for r in geom_rings(el) if len(r) > 2]
        if 'building' not in t:   # às vezes o próprio prédio é o "campus" no OSM: continua sendo prédio
            continue
    if el['type'] == 'node':
        p = xy(el['lat'], el['lon'])
        if 'entrance' in t:
            ent_nodes.append({'p': p, 'main': t.get('entrance') == 'main'})
        elif inside(p):
            stops.append({'p': p, 'name': t.get('name', 'Ponto de ônibus')})
        continue
    if 'building' in t:
        for ring in geom_rings(el)[:1]:
            if len(ring) < 3 or not inside(centroid(ring)):
                continue
            lv = t.get('building:levels')
            try:
                h = float(str(t.get('height', '')).replace('m', '').strip()) if 'height' in t else (float(lv) * 3.4 if lv else None)
            except ValueError:
                h = None
            feat = FEATURED.get((el['type'], el['id']))
            b = {'id': el['type'][0] + str(el['id']), 'r': ring[:-1] if ring[0] == ring[-1] else ring, 'h': round(h or 0, 1)}
            if h:
                b['hs'] = 'osm'
            if feat:
                b['cat'], b['short'], b['name'] = feat[:3]
                if len(feat) > 3:
                    b['parent'] = feat[3]
            elif t.get('name'):
                b['name'] = t['name']
            buildings.append(b)
        continue
    kv = next(((k, t[k]) for k in ('leisure', 'landuse', 'natural') if k in t), None)
    if 'waterway' in t and el['type'] == 'way':
        rivers.append([xy(g['lat'], g['lon']) for g in el['geometry']])
    elif kv and kv[1] == 'water':
        water += geom_rings(el)
    elif kv in GREEN:
        for r in geom_rings(el):
            greens.append({'r': r, 'wood': kv[1] in ('wood', 'wetland', 'park', 'forest', 'scrub')})
    elif kv and kv[1] in ('pitch', 'swimming_pool'):
        pitches += geom_rings(el)
    elif t.get('amenity') == 'parking' and el['type'] == 'way':
        parking += geom_rings(el)
    elif 'highway' in t and el['type'] == 'way' and t.get('area') != 'yes':
        hw = t['highway']
        pts = [xy(g['lat'], g['lon']) for g in el['geometry']]
        if hw in ('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link'):
            kind = 'road'
        elif hw in ('residential', 'service', 'living_street', 'unclassified', 'busway', 'tertiary_link', 'track'):
            kind = 'street'
        else:
            kind = 'foot'
        roads.append({'k': kind, 'p': pts})
        if kind == 'foot':
            foot_ends += [pts[0], pts[-1]]
        if hw in FOOT_OK:
            for nid, p in zip(el['nodes'], pts):
                graph_nodes[nid] = p
            for a, b in zip(el['nodes'], el['nodes'][1:]):
                graph_edges.append([a, b, 1 if hw == 'steps' else 0, t.get('name', '')])

for x in CFG.get('extras', []):   # altura fixa (o levantamento de SC é anterior ao prédio)
    buildings.append({'id': 'x-' + x['id'], 'r': [xy(la, lo) for la, lo in x['r']], 'h': x['h'], 'name': x['name']})

if 'heights' in FLAGS:   # altura medida no levantamento aéreo de SC (sc_raster.py)
    H = json.load(open(FLAGS['heights']))
    for b in buildings:
        m = H.get(b['id'])
        if m and not b['h'] and m['ok']:
            b['h'], b['hs'] = m['h'], 'medida'

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import entrances
street_pts = [p for r in roads if r['k'] != 'foot' for p in r['p']]
foot_pts = [p for r in roads if r['k'] == 'foot' for p in r['p']]
for b in buildings:
    if 'cat' in b:
        b['ent'] = entrances.find(b['r'], ent_nodes, foot_ends, foot_pts, street_pts or foot_pts or [b['r'][0]])

trees = []
if 'trees' in FLAGS:
    trees = [t for t in json.load(open(FLAGS['trees'])) if t[3] >= 2 and inside(t[:2])]

merged = []
for s in stops:
    if not any(m['name'] == s['name'] and math.dist(m['p'], s['p']) < 40 for m in merged):
        merged.append({**s, 'lines': []})

idx = {nid: i for i, nid in enumerate(graph_nodes)}
names = sorted({e[3] for e in graph_edges})
name_idx = {n: i for i, n in enumerate(names)}
graph = {'n': list(graph_nodes.values()),
         'e': [[idx[a], idx[b], st, name_idx[nm]] for a, b, st, nm in graph_edges if a in idx and b in idx],
         'names': names}

# "você está aqui" da demo: config ou centro do contorno do campus (ou do recorte)
if CFG.get('me'):
    me = xy(*CFG['me'])
elif campus:
    big = max(campus, key=len)
    me = centroid(big)
else:
    me = [0, 0]

# entorno (ruas, mata e água além do recorte): ver around.py
extra = {}
if 'around' in FLAGS:
    import around
    extra['around'] = around.build(json.load(open(FLAGS['around']))['elements'], xy, geom_rings, [HALF_W, HALF_H],
                                   {(el['type'], el['id']) for el in els})

data = {
    'meta': {'key': CFG['key'], 'nome': CFG['nome'], 'curto': CFG.get('curto', CFG['nome']), 'me': me,
             'aula': CFG.get('aula')},
    'half': [round(HALF_W), round(HALF_H)],
    'campus': campus, 'buildings': buildings, 'greens': greens, 'water': water, 'rivers': rivers,
    'pitches': pitches, 'parking': parking, 'roads': roads, 'stops': merged, 'trees': trees,
    'lines': {}, 'graph': graph, **extra,
}
with open(OUT, 'w') as f:
    f.write(f'window.CAMPI=window.CAMPI||{{}};window.CAMPI[{json.dumps(CFG["key"])}]=' +
            json.dumps(data, separators=(',', ':'), ensure_ascii=False) + ';')
feat = [b for b in buildings if 'cat' in b]
missing = [f'{k[0]}/{k[1]}' for k in FEATURED if not any(b['id'] == k[0][0] + str(k[1]) for b in buildings)]
print(f"{CFG['key']}: prédios {len(buildings)} · destaques {len(feat)}/{len(FEATURED)} · paradas {len(merged)} · "
      f"árvores {len(trees)} · contorno do campus {len(campus)} anel(is) · grafo {len(graph['n'])} nós"
      + (f" · entorno {extra['around']['m']} m, {len(extra['around']['road']) + len(extra['around']['street'])} ruas" if extra else '')
      + (f"\n  ⚠ destaques não encontrados no recorte: {missing}" if missing else ''))

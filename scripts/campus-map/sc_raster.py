"""Alturas dos prédios e árvores reais a partir do levantamento aerofotogramétrico de SC (2010–2012, 1 m).

Baixa MDS (superfície) e MDT (terreno) do WCS público do SIGSC para o recorte do campus,
mede altura = MDS - MDT dentro de cada prédio e acha copas (máximos locais fora dos prédios).

Uso: <venv>/bin/python sc_raster.py <config.json> <data-<key>.js> <pasta de saída>
Saída: heights.json, trees.json, MDS.tif, MDT.tif e um relatório de validação no stdout.
Depois: build_data.py ... --heights heights.json --trees trees.json
"""
import json, math, os, sys, urllib.request
import numpy as np, tifffile
from pyproj import Transformer

CFG = json.load(open(sys.argv[1]))
DATA = sys.argv[2]
OUTDIR = sys.argv[3]
os.makedirs(OUTDIR, exist_ok=True)

S, W, N, E = CFG['bbox']
LAT0, LON0 = (S + N) / 2, (W + E) / 2
KX, KY = 111320 * math.cos(math.radians(LAT0)), 110540
to_utm = Transformer.from_crs(4326, 31982, always_xy=True)
to_ll = Transformer.from_crs(31982, 4326, always_xy=True)

xs, ys = zip(*[to_utm.transform(lon, lat) for lon in (W, E) for lat in (S, N)])
X0, Y0, X1, Y1 = int(min(xs)) - 20, int(min(ys)) - 20, int(max(xs)) + 20, int(max(ys)) + 20
for cov in ('MDS', 'MDT'):
    dest = f'{OUTDIR}/{cov}.tif'
    if os.path.exists(dest):
        continue
    url = (f'https://sigsc.sc.gov.br/sigserver/SIGSC/wcs?service=WCS&version=2.0.1&request=GetCoverage'
           f'&coverageId=SIGSC__{cov}-2012&format=image/tiff&subset=E({X0},{X1})&subset=N({Y0},{Y1})')
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 Chrome/120'})
    raw = urllib.request.urlopen(req, timeout=300).read()
    if raw[:2] not in (b'MM', b'II'):
        sys.exit(f'WCS não devolveu TIFF para {cov}: {raw[:300]!r}')
    open(dest, 'wb').write(raw)

mds = tifffile.imread(f'{OUTDIR}/MDS.tif').astype(np.float32)
mdt = tifffile.imread(f'{OUTDIR}/MDT.tif').astype(np.float32)
if mds.shape != (Y1 - Y0, X1 - X0):
    print(f'⚠ raster {mds.shape} ≠ recorte pedido {(Y1 - Y0, X1 - X0)}; assumindo origem no canto superior esquerdo')
ndsm = mds - mdt
ndsm[(mds <= -1000) | (mdt <= -1000) | ~np.isfinite(ndsm)] = 0   # sem dado
Hh, Ww = ndsm.shape
cobertura = float(np.mean(mds > 0))
print(f'cobertura do raster: {cobertura:.0%} dos pixels com superfície')

D = json.loads(open(DATA).read().split('=', 2)[2].rstrip(';'))


def local_to_px(p, shift=(0, 0)):
    e, n = to_utm.transform(p[0] / KX + LON0, p[1] / KY + LAT0)
    return e - X0 + shift[0], Y1 - n + shift[1]


def px_to_local(c, r, shift):
    lon, lat = to_ll.transform(X0 + (c - shift[0]), Y1 - (r - shift[1]))
    return [(lon - LON0) * KX, (lat - LAT0) * KY]


def poly_mask(poly, buf=0.0):
    xs, ys = [p[0] for p in poly], [p[1] for p in poly]
    c0, c1 = max(0, int(min(xs) - buf)), min(Ww - 1, int(max(xs) + buf) + 1)
    r0, r1 = max(0, int(min(ys) - buf)), min(Hh - 1, int(max(ys) + buf) + 1)
    if c1 <= c0 or r1 <= r0:
        return None
    cc, rr = np.meshgrid(np.arange(c0, c1 + 1) + .5, np.arange(r0, r1 + 1) + .5)
    m = np.zeros(cc.shape, bool)
    j = len(poly) - 1
    for i in range(len(poly)):
        (xi, yi), (xj, yj) = poly[i], poly[j]
        m ^= ((yi > rr) != (yj > rr)) & (cc < (xj - xi) * (rr - yi) / ((yj - yi) or 1e-9) + xi)
        j = i
    d = np.full(cc.shape, 1e9)
    for i in range(len(poly)):
        (ax, ay), (bx, by) = poly[i], poly[(i + 1) % len(poly)]
        dx, dy = bx - ax, by - ay
        L2 = dx * dx + dy * dy or 1e-9
        t = np.clip(((cc - ax) * dx + (rr - ay) * dy) / L2, 0, 1)
        d = np.minimum(d, np.hypot(cc - (ax + t * dx), rr - (ay + t * dy)))
    return (r0, r1, c0, c1), m, d


def measure(ring, shift):
    res = poly_mask([local_to_px(p, shift) for p in ring])
    if not res:
        return None
    (r0, r1, c0, c1), m, d = res
    core = m & (d > 1.5)
    use = core if core.sum() >= 6 else m
    v = ndsm[r0:r1 + 1, c0:c1 + 1][use]
    return v if v.size >= 4 else None


# 1) alinhamento: o deslocamento (px) que melhor bate com as alturas do OSM; sem referência, nenhum
ref = [b for b in D['buildings'] if b.get('hs') == 'osm' and b['h'] >= 6][:300]
shift, info = (0, 0), 'sem prédios com altura no OSM para validar; deslocamento (0, 0)'
if len(ref) >= 8:
    best = None
    for dx in range(-5, 6):
        for dy in range(-5, 6):
            err = [abs(float(np.percentile(v, 70)) - b['h']) for b in ref if (v := measure(b['r'], (dx, dy))) is not None]
            e = float(np.median(err)) if err else 1e9
            if best is None or e < best[0]:
                best = (e, (dx, dy), len(err))
    shift = best[1]
    info = f'deslocamento {shift} px · erro mediano {best[0]:.1f} m em {best[2]} prédios com altura no OSM'
print('alinhamento:', info)

# 2) alturas
heights = {}
for b in D['buildings']:
    v = measure(b['r'], shift)
    if v is None:
        continue
    h = float(np.percentile(v, 70))
    heights[b['id']] = {'h': round(h, 1), 'ok': bool(h >= 2.5 and v.size >= 6), 'n': int(v.size)}
json.dump(heights, open(f'{OUTDIR}/heights.json', 'w'))
ok = sum(1 for x in heights.values() if x['ok'])
print(f'alturas medidas: {ok} de {len(D["buildings"])} prédios')

# 3) árvores: máximos locais (janela 7x7) de 3,5–35 m fora dos prédios (com 2 m de folga)
mask = np.zeros((Hh, Ww), bool)
for b in D['buildings']:
    res = poly_mask([local_to_px(p, shift) for p in b['r']], 2.0)
    if res:
        (r0, r1, c0, c1), m, d = res
        mask[r0:r1 + 1, c0:c1 + 1] |= m | (d < 2.0)
R = 3
pad = np.pad(ndsm, R, constant_values=-1e9)
mx = np.full(ndsm.shape, -1e9, np.float32)
for dy in range(-R, R + 1):
    for dx in range(-R, R + 1):
        mx = np.maximum(mx, pad[R + dy:R + dy + Hh, R + dx:R + dx + Ww])
rr, cc = np.nonzero((ndsm >= mx) & (ndsm >= 3.5) & (ndsm <= 35) & ~mask)
trees = []
for r, c in zip(rr, cc):
    h = float(ndsm[r, c])
    rad = []
    for ang in range(0, 360, 45):
        vx, vy = math.cos(math.radians(ang)), math.sin(math.radians(ang))
        k = 1
        while k < 9:
            x, y = int(c + vx * k), int(r + vy * k)
            if not (0 <= x < Ww and 0 <= y < Hh) or ndsm[y, x] < h * 0.5:
                break
            k += 1
        rad.append(k)
    p = px_to_local(c + .5, r + .5, shift)
    trees.append([round(p[0], 1), round(p[1], 1), round(h, 1), round(float(np.clip(np.median(rad) + .5, 1.5, 7.5)), 1)])
if len(trees) > 9000:   # recorte grande/rural: fica com as mais altas para não pesar no celular
    trees = sorted(trees, key=lambda t: -t[2])[:9000]
json.dump(trees, open(f'{OUTDIR}/trees.json', 'w'))
print(f'árvores: {len(trees)}')

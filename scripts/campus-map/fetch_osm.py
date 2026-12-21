"""Baixa do Overpass tudo que o mapa precisa dentro do recorte do campus.

Uso: python3 -I fetch_osm.py <config.json> <saida osm.json> [--around]
config.json: {"bbox": [sul, oeste, norte, leste], ...}
--around: em vez do recorte, baixa só ruas, mata e água do entorno (ver around.py).
"""
import json, math, os, sys, time, urllib.parse, urllib.request

cfg = json.load(open(sys.argv[1]))
S, W, N, E = cfg['bbox']
AROUND = '--around' in sys.argv[3:]
B = f'{S},{W},{N},{E}'
Q = f"""[out:json][timeout:180];
(
  way["building"]({B}); relation["building"]({B});
  way["highway"]({B});
  node["highway"="bus_stop"]({B}); node["public_transport"="platform"]["bus"="yes"]({B});
  node["entrance"]({B});
  way["natural"]({B}); way["waterway"]({B}); relation["natural"="water"]({B});
  way["landuse"]({B}); way["leisure"]({B});
  way["amenity"~"^(university|college|parking)$"]({B});
  relation["amenity"~"^(university|college)$"]({B});
);
out geom;"""
if AROUND:
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import around
    ky, kx = 110540, 111320 * math.cos(math.radians((S + N) / 2))
    m = around.margin([(E - W) / 2 * kx, (N - S) / 2 * ky])
    Q = around.query(f'{S - m / ky},{W - m / kx},{N + m / ky},{E + m / kx}')
SERVIDORES = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter',
              'https://overpass.kumi.systems/api/interpreter']

for tentativa in range(5):
    for url in SERVIDORES:
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode({'data': Q}).encode(),
                                         headers={'User-Agent': 'osm-campus-map/1.0', 'Accept': 'application/json'})
            raw = urllib.request.urlopen(req, timeout=200).read()
            d = json.loads(raw)
            if d.get('elements'):
                json.dump(d, open(sys.argv[2], 'w'))
                from collections import Counter
                c = Counter('building' if 'building' in e.get('tags', {}) else e.get('tags', {}).get('highway', e['type'])
                            for e in d['elements'])
                print(f'{len(d["elements"])} elementos · prédios {c["building"]} · paradas {c["bus_stop"]} ({url})')
                sys.exit(0)
        except Exception as e:  # servidor ocupado/timeout: tenta o próximo
            print(f'{url}: {e}', file=sys.stderr)
    time.sleep(10 * (tentativa + 1))
sys.exit('Overpass não respondeu')

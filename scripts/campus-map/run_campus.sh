#!/bin/bash
# Gera (ou atualiza) o mapa 3D de uma unidade e importa no app.
#
#   scripts/campus-map/run_campus.sh <chave>          ex.: joinville, ararangua-mato-alto
#   REBAIXAR_OSM=1 scripts/campus-map/run_campus.sh <chave>   força baixar o OSM de novo
#
# Passos: OSM (Overpass, recorte + entorno) → dados → alturas e árvores do levantamento aéreo de SC (SIGSC) → dados
# finais → node scripts/import-campus-map.mjs (grava features/map/data/<chave>.json).
# Requer Python 3 com numpy/pyproj/tifffile (ver README.md) e Node.
set -euo pipefail
T="$(cd "$(dirname "$0")" && pwd)"
K="${1:?uso: run_campus.sh <chave>}"
D="$T/campi/$K"
[ -f "$D/config.json" ] || { echo "sem $D/config.json"; exit 1; }
PY="${PYTHON:-$T/.venv/bin/python}"
[ -x "$PY" ] || { echo "Crie o ambiente: python3 -m venv $T/.venv && $T/.venv/bin/pip install -r $T/requirements.txt"; exit 1; }

[ -n "${REBAIXAR_OSM:-}" ] && rm -f "$D/osm.json" "$D/osm-around.json"
[ -s "$D/osm.json" ] || python3 -I "$T/fetch_osm.py" "$D/config.json" "$D/osm.json"
[ -s "$D/osm-around.json" ] || python3 -I "$T/fetch_osm.py" "$D/config.json" "$D/osm-around.json" --around
python3 -I "$T/build_data.py" "$D/config.json" "$D/osm.json" "$D/data-$K.js" >/dev/null
"$PY" "$T/sc_raster.py" "$D/config.json" "$D/data-$K.js" "$D/sc"
python3 -I "$T/build_data.py" "$D/config.json" "$D/osm.json" "$D/data-$K.js" --heights "$D/sc/heights.json" --trees "$D/sc/trees.json" --around "$D/osm-around.json"
node "$T/../import-campus-map.mjs" "$D/data-$K.js" "$D/config.json"

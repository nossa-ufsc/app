# Gerador dos mapas dos campi

Gera os arquivos `features/map/data/<chave>.json` de cada unidade da UFSC a partir do OpenStreetMap e do levantamento aéreo de SC, e já importa no app.

```bash
python3 -m venv scripts/campus-map/.venv
scripts/campus-map/.venv/bin/pip install -r scripts/campus-map/requirements.txt

scripts/campus-map/run_campus.sh joinville
REBAIXAR_OSM=1 scripts/campus-map/run_campus.sh joinville # força baixar o OSM de novo
```

Precisa de `python3` e `node` no PATH. O script usa o Python do `.venv` pro `sc_raster.py` (dá pra trocar com a env `PYTHON`).

## Unidades (`campi/<chave>/config.json`)

| Chave | Campus no app | O que cobre |
| --- | --- | --- |
| `florianopolis` | florianopolis | Campus Trindade (55 destaques) |
| `joinville` | joinville | Sede no Perini Business Park (Blocos U, C e L1) |
| `blumenau` | blumenau | Sede Salto do Norte (Blocos A, B e Teatro) |
| `blumenau-velha` | blumenau | Sede Velha (laboratórios) |
| `ararangua` | ararangua | Unidade Jardim das Avenidas (Blocos A/B, C e RU) |
| `ararangua-mato-alto` | ararangua | Unidade Mato Alto (CTS01) |
| `curitibanos` | curitibanos | Campus Curitibanos (CBS-01, CBS-02 e casas de vegetação) |

O campus no app vem do prefixo da chave (`ararangua-mato-alto` vira `ararangua`) ou do campo opcional `campusApp` no config. Os outros campos (`bbox`, `campus`, `destaques`) tão explicados no comentário no topo de `build_data.py`.

## O que o pipeline faz

1. `fetch_osm.py`: baixa prédios, caminhos, áreas verdes, água, pontos de ônibus e entradas pelo Overpass (tenta 3 servidores porque costuma dar timeout em horário de pico). Guarda cache em `campi/<chave>/osm.json`. Com `--around` baixa só ruas, mata e água do entorno (cache em `campi/<chave>/osm-around.json`).
2. `build_data.py`: converte tudo pra metros, marca os prédios em destaque, monta o grafo de caminhos a pé e calcula as entradas (`entrances.py`: tenta nó `entrance` do OSM, depois ponta de calçada encostada no prédio, depois a fachada mais perto de um caminho).
3. `sc_raster.py`: baixa MDS (superfície) e MDT (terreno) do WCS público do SIGSC (levantamento de 2010-2012, 1 m) e salva em `campi/<chave>/sc/`. Mede a altura dos prédios (`MDS - MDT`), alinha usando prédios que já têm altura no OSM e extrai as copas das árvores fora dos prédios (até 9000 árvores nos recortes grandes).
4. `build_data.py` de novo, agora com `--heights`, `--trees` e `--around`. O `around.py` monta o entorno (campo `around` do JSON): ruas, mata e água até onde a câmera alcança no zoom out máximo, sem prédio nem calçada, pra o mapa não acabar num vazio. O mar sai da linha de costa do OSM.
5. `scripts/import-campus-map.mjs`: compacta as coordenadas, grava `features/map/data/<chave>.json` e regenera `units.ts` e `loaders.ts`.

## Limitações

- O resultado depende do que existe no OSM. Fora da Trindade tem poucos prédios mapeados e vários sem nome, então alguns rótulos foram deduzidos no `config.json`. Tem uma lista de ajustes sugeridos pro OSM em `correcoes-osm.md`.
- Prédios feitos depois de 2012 (tipo a sede de Joinville, o RU de Araranguá e blocos novos de Curitibanos) não aparecem no levantamento de SC. Sem `height` ou `building:levels` no OSM, os prédios em destaque ficam com 2 andares por padrão.
- Quando o OSM já traz `height` ou `building:levels`, esse valor vence o que foi medido no raster (ex.: no Bloco B de Blumenau o OSM marca 3 andares e o raster mediu ~16 m).

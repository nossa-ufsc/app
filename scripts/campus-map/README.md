# Gerador dos mapas 3D dos campi

Gera os dados da aba Mapa (`features/map/data/<chave>.json`) de cada unidade da UFSC a partir de fontes
abertas, e importa no app.

```bash
python3 -m venv scripts/campus-map/.venv
scripts/campus-map/.venv/bin/pip install -r scripts/campus-map/requirements.txt

scripts/campus-map/run_campus.sh joinville                 # regera e importa uma unidade
REBAIXAR_OSM=1 scripts/campus-map/run_campus.sh joinville  # idem, baixando o OSM de novo
```

## Unidades (`campi/<chave>/config.json`)

| Chave | Campus do app | O que é |
| --- | --- | --- |
| `florianopolis` | florianopolis | Campus Trindade (55 destaques) |
| `joinville` | joinville | Sede no Perini Business Park (Blocos U, C, L1) |
| `blumenau` | blumenau | Sede Salto do Norte (aulas, biblioteca, RU) |
| `blumenau-velha` | blumenau | Sede Velha, Rua João Pessoa (laboratórios) |
| `ararangua` | ararangua | Unidade Jardim das Avenidas (graduação e administração) |
| `ararangua-mato-alto` | ararangua | Unidade Mato Alto (pesquisa e extensão) |
| `curitibanos` | curitibanos | Sede na Rod. Ulysses Gaboardi |

O campus do app sai do prefixo da chave (`ararangua-mato-alto` → `ararangua`) ou de `campusApp` no config.
A documentação dos campos do config está no topo de `build_data.py` (`bbox`, `campus`, `destaques`).

## Pipeline

1. `fetch_osm.py` — prédios, caminhos, vegetação, água, pontos de ônibus e entradas do recorte (Overpass;
   lento em horário de pico, tenta 3 servidores). Cache em `campi/<chave>/osm.json`.
2. `build_data.py` — geometria em metros, prédios em destaque (`destaques`), grafo de caminhos para a rota a
   pé, entradas (`entrances.py`: porta do OSM → ponta de calçada → fachada voltada ao caminho).
3. `sc_raster.py` — **alturas e árvores reais** pelo levantamento aerofotogramétrico de SC (2010–2012, 1 m,
   WCS público do SIGSC): altura = superfície − terreno dentro do prédio; árvores = picos de vegetação fora
   dos prédios. Alinha o raster comparando com prédios que têm altura no OSM. Cache em `campi/<chave>/sc/`.
4. `build_data.py` de novo, com alturas e árvores.
5. `../import-campus-map.mjs` — grava o JSON no app e regenera `units.ts`/`loaders.ts`.

## Limitações conhecidas

- **Qualidade = qualidade do OSM.** Fora da Trindade há poucos prédios mapeados e vários sem nome; alguns
  rótulos foram deduzidos (Blocos A/B/C em Blumenau e Araranguá, CBS-01, CTS01). Correções sugeridas no OSM,
  com links: ver `correcoes-osm.md`.
- **Prédios posteriores a 2012** (sede de Joinville, RU de Araranguá, blocos novos de Curitibanos) não têm
  altura medida e ficam com 2 andares, salvo `building:levels` no OSM.
- O OSM vence a medição quando tem altura própria (ex.: Bloco B de Blumenau: OSM 3 andares, medido 16 m).

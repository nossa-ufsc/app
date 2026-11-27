# Mapa 3D do campus (aba Mapa)

Maquete 3D do campus com prédios em destaque, rota a pé, pontos e linhas de ônibus.
Port da POC aprovada em 23/11/2026.

## Como está montado

- `dom/` — o mapa em si roda num **componente DOM do Expo** (`'use dom'`, WebView) com three.js.
  - `engine.ts` monta a cena: chão, prédios, janelas, árvores, rótulos, rota, ônibus e câmera.
  - `routing.ts` calcula a rota a pé (A\* no grafo de caminhos do OSM).
  - `campus-map-3d.tsx` liga as props da tela ao motor.
- `screens/map-home.tsx` — a tela nativa por cima do mapa: busca, filtros, controles e o card de baixo.
- `utils/bus.ts` — previsão de passagem do ônibus no ponto: saída do terminal (tabela oficial) +
  distância no trajeto ÷ velocidade média da faixa horária. Sempre mostrada como "previsto pela tabela".
- Ônibus vêm do Convex (`busNetworks.getByCampus`), alimentado todo dia pelo repo `nossa-ufsc/onibus-ufsc`.
- Os dados do mapa de cada campus ficam em `data/<chave>.json` e entram só no bundle do componente DOM.
  A tela nativa lê apenas `data/units.ts` (nome e recorte de cada unidade).

## Adicionar ou atualizar um campus

O gerador fica em `scripts/campus-map/` (ver o README lá): uma pasta por unidade com o `config.json`, e
`scripts/campus-map/run_campus.sh <chave>` regera tudo (OSM + alturas e árvores do levantamento aéreo de SC)
e já importa. Unidades hoje: florianopolis, joinville, blumenau, blumenau-velha, ararangua,
ararangua-mato-alto, curitibanos. O passo de importação, sozinho:

```bash
node scripts/import-campus-map.mjs <data-<chave>.js> <config.json>
```

Isso grava `features/map/data/<chave>.json` e regenera `units.ts` e `loaders.ts`. A unidade aparece sozinha
para quem é daquele campus (`config.campusApp`, ou o prefixo da chave: `ararangua-mato-alto` → `ararangua`).
Campus com mais de uma unidade ganha um seletor ao lado dos filtros. Campus sem nenhuma unidade mostra
"Mapa do campus chegando".

Ônibus de outro campus: o pipeline precisa mandar `campus` correspondente para `/ingest/bus-lines`. A tela já
lê a rede pelo campus do usuário.

## Nativo

Depende de `react-native-webview` (componentes DOM) e `expo-location` (você está aqui / tempo a pé):
**precisa de um build novo do dev client** depois de instalar.

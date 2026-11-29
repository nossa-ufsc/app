# Aba Mapa

Mapa 3D dos campi da UFSC com prédios em destaque, rota a pé e linhas/horários de ônibus.

## Como funciona

- `dom/`: o mapa 3D roda num componente DOM do Expo (`'use dom'`, dentro do `react-native-webview`) com three.js.
  - `campus-map-3d.tsx`: faz a ponte com a tela nativa. Estado pequeno vai por props; pontos e traçados de ônibus vão por métodos do ref pra não reenviar tudo a cada render.
  - `engine/campus-map-engine.ts`: monta a cena (chão, prédios, janelas, árvores, rótulos, rota, linhas/pontos e câmera). Do lado dele: `palette.ts` (cores claro/escuro), `styles.ts` (CSS dos rótulos), `quality.ts` (níveis por aparelho), `geometry.ts` (helpers e borda que dissolve), `materials.ts` e `types.ts`.
  - `routing.ts`: calcula rota a pé no grafo de caminhos do OSM (A* pra uma rota e Dijkstra pros tempos até vários destinos de uma vez).
- `screens/map-home.tsx`: só compõe a tela. Cada responsabilidade fica num hook em `hooks/`:
  - `use-map-navigation.ts`: lugar aberto, montagem da rota, busca e linha em destaque. As transições são um reducer puro (`mapNavigationReducer`); o hook só cuida de teclado, foco e vibração.
  - `use-map-bridge.ts`, `use-camera-commands.ts`, `use-map-loading.ts`, `use-map-reveal.ts`: ref/ponte com o mapa DOM, comandos de câmera, pronto/erro/prazo e a entrada suave.
  - `use-user-place.ts`, `use-next-class.ts`, `use-walk-etas.ts`, `use-walking-route.ts`, `use-bus-overlays.ts`, `use-focus-param.ts`: "você" no mapa, próxima aula, tempos a pé, rota, camada de ônibus e o `?center=&room=` vindo de outras telas.
  - `use-sheet-view.ts`: decide o que o card de baixo mostra (`SheetView`, um caso por estado) já com os dados prontos; `use-sheet-layout.ts` e `use-sheet-collapse.ts` cuidam das medidas (que viram os recortes do mapa) e de recolher.
- `components/`: UI nativa por cima do mapa. `map-canvas.tsx` (mapa + spinner), `top-bar/` (busca, filtros, controles de câmera), `search-results.tsx` e `sheet/` (o card de baixo: `floating-sheet.tsx` é o card animado reutilizável — mola na altura, entrada/saída, alça de tocar e arrastar —, `map-sheet.tsx` liga ele ao `SheetView`, `sheet-content.tsx` liga cada `SheetView` ao card certo, um arquivo por card). O `map-prewarmer.tsx` pré-aquece a WebView em segundo plano pra quem abriu o mapa nos últimos 14 dias.
- `utils/`: funções puras. `labels.ts` (textos de lugar, passagem e passo da rota), `places.ts` (busca e nome curto de ponto, usado também pelo motor), `next-class.ts`, `bus.ts`, `geo.ts`.
- `hooks/use-bus-network.ts` e `utils/bus.ts`: a rede de ônibus vem do Convex, alimentado pelo repo `nossa-ufsc/onibus-ufsc` via `POST /ingest/bus-lines`. O app assina só `busNetworks.getVersion`, baixa `busNetworks.getByCampus` quando muda e guarda em cache no disco. A previsão no ponto usa a saída do terminal da tabela oficial + o tempo oficial até o ponto (ou estima pela distância e velocidade média da faixa horária quando não tem o tempo). É sempre previsão da tabela, não GPS em tempo real.
- `hooks/use-user-location.ts`: lê o GPS em primeiro plano só enquanto a aba tá aberta e o app ativo.
- `data/`: os JSONs de cada unidade (`data/<chave>.json`) entram só no bundle da WebView via `data/loaders.ts`. A tela nativa importa só `data/units.ts` (nome e recorte `bbox`).

## Atualizar ou adicionar um campus

Os scripts que geram os dados ficam em `scripts/campus-map/` (tem um README lá com o setup do Python).

Pra regerar e importar uma unidade de uma vez:

```bash
scripts/campus-map/run_campus.sh <chave>
```

Pra rodar só a importação no app:

```bash
node scripts/import-campus-map.mjs <data-<chave>.js> <config.json>
```

Isso grava `features/map/data/<chave>.json` e regenera `data/units.ts` e `data/loaders.ts` (não edite esses dois na mão).

Unidades hoje: `florianopolis`, `joinville`, `blumenau`, `blumenau-velha`, `ararangua`, `ararangua-mato-alto` e `curitibanos`.

A unidade aparece sozinha pro campus certo (pelo campo `campusApp` do config ou pelo prefixo da chave, tipo `ararangua-mato-alto` vira `ararangua`). Se o campus tiver mais de uma unidade, aparece um seletor junto dos filtros. Se não tiver nenhuma, a tela mostra "Mapa do campus chegando".

Pra ônibus de outro campus, basta o pipeline mandar a rede com o `campus` certo pra `POST /ingest/bus-lines`. A tela já puxa pelo campus selecionado.

## Build nativo

A aba depende de `react-native-webview` (com patch em `patches/react-native-webview@14.0.1.patch` pro Android) e `expo-location`. Se instalar ou mudar algo nessas deps nativas, precisa fazer um build novo do dev client (`bun run:ios` ou `bun run:android`).

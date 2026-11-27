#!/usr/bin/env node
// Importa o mapa 3D de um campus para o app.
//
//   node scripts/import-campus-map.mjs <data-<key>.js> <config.json>
//
// Entrada: o que o pipeline de mapas gera por campus — `data-<key>.js` (window.CAMPI[key] = {...})
// e o `config.json` daquele campus (de onde vem o recorte `bbox`, que não está no data.js).
// Saída: features/map/data/<key>.json e os registros units.ts / loaders.ts regenerados a partir
// de todos os JSONs da pasta. Rodar de novo para atualizar um campus é seguro.
//
// `config.campusApp` (opcional) diz a qual campus do app (enum Campus) a unidade pertence;
// sem ele, vale o prefixo da chave ("ararangua-mato-alto" → "ararangua").

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const [, , dataPath, configPath] = process.argv;
if (!dataPath || !configPath) {
  console.error('uso: node scripts/import-campus-map.mjs <data-<key>.js> <config.json>');
  process.exit(1);
}

const APP_CAMPI = ['florianopolis', 'joinville', 'ararangua', 'blumenau', 'curitibanos'];
const DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'features',
  'map',
  'data'
);

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(dataPath, 'utf8'), sandbox);
const campi = sandbox.window.CAMPI ?? {};
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const data = campi[config.key];
if (!data)
  throw new Error(
    `"${config.key}" não está em ${dataPath} (tem: ${Object.keys(campi).join(', ')})`
  );

const campus = config.campusApp ?? config.key.split('-')[0];
if (!APP_CAMPI.includes(campus)) throw new Error(`campus do app desconhecido: ${campus}`);
for (const k of ['half', 'buildings', 'roads', 'graph']) {
  if (!data[k]) throw new Error(`${config.key}: campo obrigatório "${k}" ausente`);
}

// a demo do visualizador (aula fixa, "sua localização" inventada) não vai para o app
const { aula: _aula, me: _me, ...meta } = data.meta;

// JSON menor (o mapa o carrega e parseia dentro da WebView, também em celular fraco), mesmo
// formato: chão, ruas, árvores e nós do grafo a 0,5 m (invisível nessa escala). Prédios ficam
// a 0,1 m: `ent.e` aponta para um lado do contorno e o contorno não pode perder vértices.
const half = (v) => Math.round(v * 2) / 2;
const pt = ([x, y]) => [half(x), half(y)];
// sem vértices repetidos em sequência; se o traço some no arredondamento, mantém o original
const line = (pts, min) => {
  const outPts = [];
  for (const q of pts.map(pt)) {
    const last = outPts[outPts.length - 1];
    if (!last || last[0] !== q[0] || last[1] !== q[1]) outPts.push(q);
  }
  return outPts.length >= min ? outPts : pts;
};
const rings = (list) => (list ?? []).map((r) => line(r, 3));
const compact = {
  campus: rings(data.campus),
  greens: (data.greens ?? []).map((g) => ({ ...g, r: line(g.r, 3) })),
  water: rings(data.water),
  rivers: (data.rivers ?? []).map((r) => line(r, 2)),
  pitches: rings(data.pitches),
  parking: rings(data.parking),
  roads: data.roads.map((r) => ({ ...r, p: line(r.p, 2) })),
  // `lines` é opcional no formato; vazio não precisa viajar
  stops: (data.stops ?? []).map(({ lines, ...s }) => (lines?.length ? { ...s, lines } : s)),
  graph: { ...data.graph, n: data.graph.n.map(pt) },
};
if (data.trees)
  compact.trees = data.trees.map(([x, y, h, r]) => [half(x), half(y), half(h), half(r)]);
const out = { ...data, ...compact, meta: { ...meta, campus, bbox: config.bbox } };

fs.mkdirSync(DIR, { recursive: true });
fs.writeFileSync(path.join(DIR, `${config.key}.json`), JSON.stringify(out));

// registro: um import preguiçoso por unidade, agrupado por campus do app
const unidades = fs
  .readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .map((f) => {
    const m = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')).meta;
    return { key: m.key, campus: m.campus, nome: m.nome, curto: m.curto, bbox: m.bbox };
  })
  .sort((a, b) => a.key.localeCompare(b.key));

const linhasMeta = unidades.map(
  (u) =>
    `  { key: ${JSON.stringify(u.key)}, campus: ${JSON.stringify(u.campus)}, name: ${JSON.stringify(u.nome)}, shortName: ${JSON.stringify(u.curto)}, bbox: ${JSON.stringify(u.bbox)} },`
);
fs.writeFileSync(
  path.join(DIR, 'units.ts'),
  `// GERADO por scripts/import-campus-map.mjs — não editar à mão.
// Só metadados: a tela nativa importa isto; os JSONs ficam no bundle do mapa (loaders.ts).
import type { CampusMapUnit } from '../types';

export const CAMPUS_MAP_UNITS: CampusMapUnit[] = [
${linhasMeta.join('\n')}
];
`
);
const loaders = unidades.map((u) => `  ${JSON.stringify(u.key)}: () => import('./${u.key}.json'),`);
fs.writeFileSync(
  path.join(DIR, 'loaders.ts'),
  `// GERADO por scripts/import-campus-map.mjs — não editar à mão.
// Importado só pelo componente DOM do mapa.
import type { CampusMapData } from '../types';

export const CAMPUS_MAP_LOADERS: Record<string, () => Promise<{ default: unknown }>> = {
${loaders.join('\n')}
};

export async function loadCampusMap(key: string): Promise<CampusMapData | null> {
  const load = CAMPUS_MAP_LOADERS[key];
  return load ? ((await load()).default as CampusMapData) : null;
}
`
);
if (fs.existsSync(path.join(DIR, 'index.ts'))) fs.rmSync(path.join(DIR, 'index.ts'));

const kb = Math.round(fs.statSync(path.join(DIR, `${config.key}.json`)).size / 1024);
console.log(
  `${config.key} (${campus}) importado: ${kb} KB · ${data.buildings.length} prédios · ${(data.trees ?? []).length} árvores`
);
console.log(`registro: ${unidades.map((u) => u.key).join(', ')}`);

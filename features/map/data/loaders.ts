// GERADO por scripts/import-campus-map.mjs — não editar à mão.
// Importado só pelo componente DOM do mapa.
import type { CampusMapData } from '../types';

export const CAMPUS_MAP_LOADERS: Record<string, () => Promise<{ default: unknown }>> = {
  ararangua: () => import('./ararangua.json'),
  'ararangua-mato-alto': () => import('./ararangua-mato-alto.json'),
  blumenau: () => import('./blumenau.json'),
  'blumenau-velha': () => import('./blumenau-velha.json'),
  curitibanos: () => import('./curitibanos.json'),
  florianopolis: () => import('./florianopolis.json'),
  joinville: () => import('./joinville.json'),
};

export async function loadCampusMap(key: string): Promise<CampusMapData | null> {
  const load = CAMPUS_MAP_LOADERS[key];
  return load ? ((await load()).default as CampusMapData) : null;
}

import type { MapPlace } from '../types';

const normalize = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Nome curto de ponto de ônibus ("Rua Delfino Conti (2)" → "Delfino Conti"). */
export const shortStopName = (name: string) =>
  name
    .replace(/^Avenida /, 'Av. ')
    .replace(/^Rua /, '')
    .replace(/ \(\d+\)$/, '')
    .replace('Professora ', 'Prof.ª ')
    .replace('Engenheiro Agrônomo ', 'Eng. ')
    .replace('Deputado ', 'Dep. ')
    .replace('Desembargador ', 'Des. ')
    .replace('Capitão ', 'Cap. ');

const MAX_RESULTS = 40;

/** Resultados: sem texto, só os lugares em destaque; com texto, tudo que casa com sigla ou nome. */
export function searchPlaces(places: MapPlace[], query: string, extra: MapPlace[] = []) {
  const q = normalize(query.trim());
  const pool = [...extra, ...places];
  const list = q
    ? pool.filter((p) => normalize(`${p.short ?? ''} ${p.name} ${p.poi?.tags ?? ''}`).includes(q))
    : pool.filter((p) => p.kind === 'me' || (p.category && !p.parent));
  return list.slice(0, MAX_RESULTS);
}

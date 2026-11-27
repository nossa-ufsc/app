import type { XY } from '../types';

/** Mesma projeção do pipeline de mapas: metros em torno do centro do recorte (x leste, y norte). */
export function makeProjection(bbox: [number, number, number, number]) {
  const [s, w, n, e] = bbox;
  const lat0 = (s + n) / 2;
  const lon0 = (w + e) / 2;
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const ky = 110_540;
  return {
    toLocal: (lat: number, lon: number): XY => [
      Math.round((lon - lon0) * kx * 10) / 10,
      Math.round((lat - lat0) * ky * 10) / 10,
    ],
    half: [((e - w) / 2) * kx, ((n - s) / 2) * ky] as XY,
  };
}

/** Corta polilinhas ao retângulo do mapa (± margem), quebrando em trechos onde saem e voltam. */
export function clipToHalf(lines: XY[][], half: XY, margin = 20): XY[][] {
  const [hw, hh] = [half[0] + margin, half[1] + margin];
  const inside = (p: XY) => Math.abs(p[0]) <= hw && Math.abs(p[1]) <= hh;
  const out: XY[][] = [];
  for (const line of lines) {
    let run: XY[] = [];
    for (const p of line) {
      if (inside(p)) run.push(p);
      else {
        if (run.length > 1) out.push(run);
        run = [];
      }
    }
    if (run.length > 1) out.push(run);
  }
  return out;
}

export const formatDistance = (m: number, locale = 'pt-BR') =>
  m < 1000
    ? `${Math.max(10, Math.round(m / 10) * 10)}\u00A0m`
    : `${(m / 1000).toLocaleString(locale, { maximumFractionDigits: 1 })}\u00A0km`;

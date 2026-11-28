/** Uma casa decimal com vírgula, como o Moodle e o CAGR mostram as notas. */
export const decimal = (value: number) => value.toFixed(1).replace('.', ',');

/** Arredonda pra cima numa casa: nunca promete menos que o necessário. */
export const ceilTenth = (value: number) => Math.max(0, Math.ceil(value * 10 - 1e-9) / 10);

/** Nota que ainda falta tirar, já arredondada pra cima. */
export const neededDecimal = (value: number) => decimal(ceilTenth(value));

/** "5,75", "7,4" e "8,0": duas casas só quando a segunda importa. */
export const gradeLabel = (value: number) => {
  const hundredths = Math.round(value * 100);
  return hundredths % 10 === 0
    ? decimal(hundredths / 100)
    : (hundredths / 100).toFixed(2).replace('.', ',');
};

/** Número sem zeros sobrando: 8 → "8", 7,5 → "7,5", 7,25 → "7,25". */
export const plainNumber = (value: number) =>
  String(Math.round(value * 100) / 100).replace('.', ',');

/** Posição de uma nota de 0 a 10 na régua, em %. */
export const gradePosition = (value: number) =>
  `${Math.min(100, Math.max(0, value * 10))}%` as const;

/** "7,5", "7.5" ou ",5" → número; vazio ou qualquer outra coisa ("7,5,0", "8a") → null. */
export const parseGradeInput = (raw: string) => {
  const normalized = raw.trim().replace(',', '.');
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
};

/** Valor da avaliação na escala dela: "8", "7,5" ou "85 / 100"; simulada ou vazia à parte. */
export const itemValueLabel = (item: {
  value: number | null;
  min: number;
  max: number;
  simulated10: number | null;
}) => {
  if (item.value === null) return item.simulated10 !== null ? decimal(item.simulated10) : '—';
  return item.min === 0 && item.max === 10
    ? plainNumber(item.value)
    : `${plainNumber(item.value)} / ${plainNumber(item.max)}`;
};

export const weightLabel = (value: number) =>
  `${Number.isInteger(Math.round(value * 10) / 10) ? Math.round(value) : decimal(value)}%`;

/**
 * Esconde do autocapture de toques do PostHog (hoje desligado) os elementos que mostram
 * nota. Não cobre session replay: se ele for ligado, as telas de nota precisam de
 * `PostHogMaskView`. A prop não existe nos tipos do React Native.
 */
export const noCapture = { 'ph-no-capture': true } as object;

import type { MoodleGradeGroup, MoodleGradeItem } from '../api/moodle-client';

/**
 * A UFSC arredonda a média final para o meio ponto mais próximo, então 5,75 já
 * vira 6,0 e aprova. É esse o corte real, não o 6,0 que aparece no histórico.
 */
export const PASSING_GRADE = 5.75;

/** Uma avaliação para a conta: peso no curso (qualquer escala) e nota de 0 a 10. */
export interface GradeEntry {
  key: string;
  /** null = o Moodle não disse; divide o peso que sobrar com as outras sem peso. */
  weight: number | null;
  grade10: number | null;
}

export interface GradeSimulationResult {
  /** Peso de cada avaliação no curso, normalizado para somar 100. */
  weights: Record<string, number>;
  /** Média sobre o que já tem nota (o "média parcial" da tela). */
  currentAverage: number | null;
  /** Pontos já garantidos na nota final (0..10): o que a régua mostra. */
  earnedPoints: number;
  /** Porcentagem do peso total já avaliada (0..100). */
  evaluatedWeightPct: number;
  /** Porcentagem do peso total ainda em aberto (0..100). */
  remainingWeightPct: number;
  /** Nota mínima (0..10) na média das avaliações restantes para chegar em `targetGrade`. */
  neededOnRemaining: number | null;
  /** Já garantiu a aprovação mesmo tirando 0 no resto. */
  alreadyPassed: boolean;
  /** Não dá mais pra chegar em `targetGrade` (precisaria de mais de 10). */
  impossible: boolean;
}

/** Nota na escala do item → 0..10. */
export const toTen = (raw: number, min: number, max: number) => {
  const range = max - min;
  if (!Number.isFinite(range) || range <= 0) return raw;
  return ((raw - min) / range) * 10;
};

/**
 * Pesos normalizados para somar 100. Sem nenhum peso → média aritmética. Com alguns
 * faltando, os sem peso dividem o que sobra até 100 (se sobrar).
 */
export const normalizeWeights = (entries: Pick<GradeEntry, 'key' | 'weight'>[]) => {
  const out: Record<string, number> = {};
  if (entries.length === 0) return out;
  const known = entries.filter((e) => e.weight !== null && Number.isFinite(e.weight));
  if (known.length === 0) {
    for (const e of entries) out[e.key] = 100 / entries.length;
    return out;
  }
  const knownSum = known.reduce((acc, e) => acc + Math.max(0, e.weight ?? 0), 0);
  const unknown = entries.length - known.length;
  const leftover = unknown > 0 && knownSum < 100 ? (100 - knownSum) / unknown : 0;
  const raw = entries.map((e) =>
    e.weight !== null && Number.isFinite(e.weight) ? Math.max(0, e.weight) : leftover
  );
  const total = raw.reduce((a, b) => a + b, 0);
  entries.forEach((e, i) => {
    out[e.key] = total > 0 ? (raw[i] / total) * 100 : 100 / entries.length;
  });
  return out;
};

/**
 * Simulador de média UFSC (corte 5,75, que arredonda pra 6,0). `overrides` são notas
 * hipotéticas (0..10) por `key`, para avaliações ainda sem nota.
 */
export function simulateGrades(
  entries: GradeEntry[],
  {
    targetGrade = PASSING_GRADE,
    overrides = {},
  }: { targetGrade?: number; overrides?: Record<string, number> } = {}
): GradeSimulationResult {
  const weights = normalizeWeights(entries);
  if (entries.length === 0) {
    return {
      weights,
      currentAverage: null,
      earnedPoints: 0,
      evaluatedWeightPct: 0,
      remainingWeightPct: 100,
      neededOnRemaining: targetGrade,
      alreadyPassed: false,
      impossible: false,
    };
  }

  let earned = 0;
  let evaluated = 0;
  for (const entry of entries) {
    const weight = weights[entry.key] ?? 0;
    if (weight <= 0) continue;
    // Simulação só preenche o que não tem nota: a nota de verdade sempre vale.
    const override = overrides[entry.key];
    const grade =
      entry.grade10 === null && typeof override === 'number' && Number.isFinite(override)
        ? override
        : entry.grade10;
    if (grade === null || !Number.isFinite(grade)) continue;
    earned += grade * weight;
    evaluated += weight;
  }

  const remaining = Math.max(0, 100 - evaluated);
  const currentAverage = evaluated > 0 ? earned / evaluated : null;
  const earnedPoints = earned / 100;
  const neededPoints = targetGrade * 100 - earned;

  if (remaining <= 0.01) {
    return {
      weights,
      currentAverage,
      earnedPoints,
      evaluatedWeightPct: 100,
      remainingWeightPct: 0,
      neededOnRemaining: null,
      alreadyPassed: earnedPoints >= targetGrade - 1e-9,
      impossible: earnedPoints < targetGrade - 1e-9,
    };
  }

  const neededOnRemaining = Math.max(0, neededPoints / remaining);
  return {
    weights,
    currentAverage,
    earnedPoints,
    // Avaliação pendente de peso pequeno não pode virar "0% em aberto".
    evaluatedWeightPct: Math.min(99, Math.round(evaluated)),
    remainingWeightPct: Math.max(1, Math.round(remaining)),
    // Sem arredondar aqui: quem mostra arredonda pra cima (arredondar antes faz o
    // "mínimo" ficar abaixo do necessário).
    neededOnRemaining,
    alreadyPassed: neededPoints <= 1e-9,
    impossible: neededOnRemaining > 10 + 1e-9,
  };
}

const parseWeight = (formatted?: string): number | null => {
  if (!formatted || formatted === '-') return null;
  const num = Number.parseFloat(formatted.replace('%', '').replace(',', '.').trim());
  return Number.isFinite(num) ? num : null;
};

/**
 * Avaliações do Moodle como entradas do simulador. Usa o peso no curso calculado pelo
 * parser; dados salvos antes dele (sem `effectiveWeightPct`) só confiam no peso do item
 * quando não há categorias, porque ali o peso é relativo à categoria.
 */
export const moodleGradeEntries = (
  items: MoodleGradeItem[],
  groups: MoodleGradeGroup[] = []
): GradeEntry[] => {
  const hasCategories = groups.some((g) => g.categoryId !== 'root');
  return items
    .filter((i) => i.itemtype !== 'course' && Boolean(i.itemname))
    .map((item) => ({
      key: String(item.id),
      weight:
        item.effectiveWeightPct !== undefined
          ? item.effectiveWeightPct
          : hasCategories
            ? null
            : parseWeight(item.weightformatted),
      grade10:
        item.graderaw !== null && item.graderaw !== undefined
          ? toTen(item.graderaw, item.grademin ?? 0, item.grademax || 10)
          : null,
    }));
};

/** Atalho para a tela que ainda trabalha direto com o relatório do Moodle. */
export const simulateMoodleGrades = ({
  items,
  groups,
  targetGrade,
}: {
  items: MoodleGradeItem[];
  groups?: MoodleGradeGroup[];
  targetGrade?: number;
}) => simulateGrades(moodleGradeEntries(items, groups), { targetGrade });

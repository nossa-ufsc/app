import type { MoodleGradeGroup, MoodleGradeItem } from '../api/moodle-client';

/**
 * A UFSC arredonda a média final para o meio ponto mais próximo, então 5,75 já
 * vira 6,0 e aprova. É esse o corte real, não o 6,0 que aparece no histórico.
 */
export const PASSING_GRADE = 5.75;

export interface GradeSimulationInput {
  items: MoodleGradeItem[];
  /** Grupos/categorias hierárquicas do Moodle (quando disponíveis, respeita os pesos por categoria). */
  groups?: MoodleGradeGroup[];
  /** Nota alvo (padrão UFSC: 5,75, que arredonda para 6,0). */
  targetGrade?: number;
  /** Notas hipotéticas digitadas pelo aluno para itens ainda sem nota (`item.id -> nota 0..10`). */
  overrides?: Record<number, number>;
}

export interface GradeSimulationResult {
  /** Média ponderada atual considerando apenas itens já com nota (ou simulados). */
  currentAverage: number | null;
  /** Porcentagem do peso total já avaliada (0..100). */
  evaluatedWeightPct: number;
  /** Porcentagem do peso total ainda em aberto (0..100). */
  remainingWeightPct: number;
  /** Nota mínima (escala 0..10) necessária na média das avaliações restantes para atingir `targetGrade`. */
  neededOnRemaining: number | null;
  /** Se já garantiu a aprovação matematicamente (mesmo tirando 0 nas restantes). */
  alreadyPassed: boolean;
  /** Se é matematicamente impossível atingir `targetGrade` (precisaria > 10). */
  impossible: boolean;
}

const parseWeight = (formatted?: string): number | null => {
  if (!formatted || formatted === '-') return null;
  const num = Number.parseFloat(formatted.replace('%', '').replace(',', '.').trim());
  return Number.isFinite(num) && num > 0 ? num : null;
};

const normalizeToTen = (raw: number, max: number): number => {
  if (!max || max <= 0) return raw;
  return (raw / max) * 10;
};

/**
 * Simulador de média UFSC (padrão 6,0) baseado nos `MoodleGradeItem[]` reais da disciplina.
 * Suporta tanto disciplinas com pesos configurados no Moodle quanto média aritmética simples.
 */
export function simulateMoodleGrades({
  items,
  groups,
  targetGrade = PASSING_GRADE,
  overrides = {},
}: GradeSimulationInput): GradeSimulationResult {
  // Se há grupos hierárquicos com pesos de categoria, calcula o peso efetivo na disciplina
  // multiplicando (peso da categoria na disciplina) × (peso do item dentro da categoria).
  if (groups && groups.length > 0 && groups.some((g) => g.weightPct !== null && g.weightPct > 0)) {
    const weightedGroups = groups.filter((g) => g.items.length > 0);
    const totalGroupWeight =
      weightedGroups.reduce((acc, g) => acc + (g.weightPct ?? 0), 0) || 100;

    let earnedWeighted = 0;
    let evaluatedWeight = 0;

    for (const group of weightedGroups) {
      const groupShare = ((group.weightPct ?? 0) / totalGroupWeight) * 100;
      if (groupShare <= 0) continue;

      const itemWeights = group.items.map((i) => parseWeight(i.weightformatted));
      const hasItemWeights = itemWeights.some((w) => w !== null);
      const eq = 100 / group.items.length;
      const resolved = itemWeights.map((w) => (hasItemWeights ? (w ?? 0) : eq));
      const sumItemWeights = resolved.reduce((a, b) => a + b, 0) || 100;

      group.items.forEach((item, idx) => {
        const effectiveWeight = (groupShare * resolved[idx]) / sumItemWeights;
        if (effectiveWeight <= 0) return;

        const override = overrides[item.id];
        const hasOverride = typeof override === 'number' && Number.isFinite(override);
        if (hasOverride) {
          earnedWeighted += override * effectiveWeight;
          evaluatedWeight += effectiveWeight;
        } else if (item.graderaw !== null && item.graderaw !== undefined) {
          const normalized = normalizeToTen(item.graderaw, item.grademax || 10);
          earnedWeighted += normalized * effectiveWeight;
          evaluatedWeight += effectiveWeight;
        }
      });
    }

    const remainingWeight = Math.max(0, 100 - evaluatedWeight);
    const currentAverage = evaluatedWeight > 0 ? earnedWeighted / evaluatedWeight : null;
    const neededPoints = targetGrade * 100 - earnedWeighted;

    if (remainingWeight <= 0.01) {
      return {
        currentAverage,
        evaluatedWeightPct: 100,
        remainingWeightPct: 0,
        neededOnRemaining: null,
        alreadyPassed: (currentAverage ?? 0) >= targetGrade,
        impossible: (currentAverage ?? 0) < targetGrade,
      };
    }

    const neededOnRemaining = Math.max(0, neededPoints / remainingWeight);
    return {
      currentAverage,
      evaluatedWeightPct: Math.round(evaluatedWeight),
      remainingWeightPct: Math.round(remainingWeight),
      neededOnRemaining: Number(neededOnRemaining.toFixed(2)),
      alreadyPassed: neededPoints <= 0,
      impossible: neededOnRemaining > 10,
    };
  }

  const validItems = items.filter((i) => i.itemtype !== 'course' && Boolean(i.itemname));
  if (validItems.length === 0) {
    return {
      currentAverage: null,
      evaluatedWeightPct: 0,
      remainingWeightPct: 100,
      neededOnRemaining: targetGrade,
      alreadyPassed: false,
      impossible: false,
    };
  }

  const parsedWeights = validItems.map((i) => parseWeight(i.weightformatted));
  const hasWeights = parsedWeights.some((w) => w !== null);
  const equalWeight = 100 / validItems.length;

  const weights = parsedWeights.map((w) => (hasWeights ? (w ?? 0) : equalWeight));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 100;

  let earnedWeighted = 0;
  let evaluatedWeight = 0;

  validItems.forEach((item, idx) => {
    const weight = (weights[idx] / totalWeight) * 100;
    const override = overrides[item.id];
    const hasOverride = typeof override === 'number' && Number.isFinite(override);

    if (hasOverride) {
      earnedWeighted += override * weight;
      evaluatedWeight += weight;
    } else if (item.graderaw !== null && item.graderaw !== undefined) {
      const normalized = normalizeToTen(item.graderaw, item.grademax || 10);
      earnedWeighted += normalized * weight;
      evaluatedWeight += weight;
    }
  });

  const remainingWeight = Math.max(0, 100 - evaluatedWeight);
  const currentAverage = evaluatedWeight > 0 ? earnedWeighted / evaluatedWeight : null;

  const targetTotal = targetGrade * 100;
  const neededPoints = targetTotal - earnedWeighted;

  if (remainingWeight <= 0.01) {
    return {
      currentAverage,
      evaluatedWeightPct: 100,
      remainingWeightPct: 0,
      neededOnRemaining: null,
      alreadyPassed: (currentAverage ?? 0) >= targetGrade,
      impossible: (currentAverage ?? 0) < targetGrade,
    };
  }

  const neededOnRemaining = Math.max(0, neededPoints / remainingWeight);

  return {
    currentAverage,
    evaluatedWeightPct: Math.round(evaluatedWeight),
    remainingWeightPct: Math.round(remainingWeight),
    neededOnRemaining: Number(neededOnRemaining.toFixed(2)),
    alreadyPassed: neededPoints <= 0,
    impossible: neededOnRemaining > 10,
  };
}

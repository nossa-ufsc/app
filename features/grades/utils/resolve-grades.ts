import type { MoodleGradeItem } from '@/features/moodle/api/moodle-client';
import type { MoodleSubjectGrades } from '@/features/moodle/hooks/use-moodle-store';
import {
  PASSING_GRADE,
  moodleGradeEntries,
  simulateGrades,
  toTen,
  type GradeEntry,
} from '@/features/moodle/utils/grade-simulator';
import type { CustomItem, GradePlan, ResolvedGrades, ResolvedGroup, ResolvedItem } from '../types';

export const planKey = (subjectId: string, semester: number | null | undefined) =>
  `${subjectId}:${semester ?? 'local'}`;

const parsePercent = (raw?: string | null) => {
  if (!raw) return null;
  const value = parseFloat(raw.replace('%', '').replace(',', '.').trim());
  return Number.isFinite(value) ? value : null;
};

const compactWeight = (raw?: string | null) => {
  const pct = parsePercent(raw);
  if (pct === null) return null;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(1).replace('.', ',')}%`;
};

const hasGrade = (item: MoodleGradeItem) => item.graderaw !== null && item.graderaw !== undefined;

/** As edições do plano valem para o curso atual do Moodle (ou não dá pra saber). */
const sameCourse = (plan: GradePlan, moodle: MoodleSubjectGrades | null | undefined) =>
  plan.courseId === undefined ||
  moodle?.courseId === undefined ||
  plan.courseId === moodle.courseId;

const moodleTotal10 = (moodle: MoodleSubjectGrades | null | undefined) => {
  if (!moodle) return null;
  const raw = moodle.rawGrade !== null ? parseFloat(moodle.rawGrade.replace(',', '.')) : NaN;
  const value = Number.isFinite(raw)
    ? raw
    : moodle.overviewGrade
      ? parseFloat(moodle.overviewGrade.replace(',', '.'))
      : NaN;
  if (!Number.isFinite(value)) return null;
  return (value / (moodle.courseGradeMax || 10)) * 10;
};

const moodleItems = (moodle: MoodleSubjectGrades | null | undefined) =>
  (moodle?.items ?? []).filter((i) => i.itemtype !== 'course' && Boolean(i.itemname));

/**
 * Junta o que veio do Moodle com o que a pessoa pôs à mão. Regra única: se o Moodle tem
 * nota, vale a do Moodle; a manual só preenche o que ainda não saiu.
 */
export function resolveGrades(
  moodle: MoodleSubjectGrades | null | undefined,
  plan: GradePlan | null | undefined,
  overrides: Record<string, number> = {}
): ResolvedGrades {
  const mItems = moodleItems(moodle);
  const total = moodleTotal10(moodle);
  const groups = moodle?.groups ?? [];
  const moodleEntries = moodleGradeEntries(mItems, groups);
  const moodleHasWeights = moodleEntries.some((e) => e.weight !== null && e.weight > 0);

  const mode: ResolvedGrades['mode'] =
    plan?.mode === 'custom' ? 'custom' : mItems.length > 0 ? 'moodle' : 'empty';

  const groupOf = new Map<number, ResolvedGroup>();
  const hasCategories = groups.some((g) => g.categoryId !== 'root');
  if (hasCategories) {
    for (const g of groups) {
      const group: ResolvedGroup = {
        key: g.categoryId,
        // Categoria raiz: o nome ("Avaliações") vem da tradução na tela.
        name: g.categoryId === 'root' ? '' : g.name,
        // Peso no curso (subcategoria de 60% numa de 50% vale 30%), igual ao dos itens.
        weightLabel:
          g.effectiveWeightPct !== null && g.effectiveWeightPct !== undefined
            ? compactWeight(`${Math.round(g.effectiveWeightPct * 10) / 10}`)
            : compactWeight(g.weightFormatted),
      };
      for (const item of g.items) groupOf.set(item.id, group);
    }
  }

  let base: Omit<ResolvedItem, 'weightPct' | 'points' | 'simulated10' | 'simulatedPoints'>[] = [];
  let entries: GradeEntry[] = [];

  if (mode === 'moodle') {
    const edits = plan && sameCourse(plan, moodle) ? plan.gradeEdits : {};
    base = mItems.map((item) => {
      const key = String(item.id);
      const min = item.grademin ?? 0;
      const max = item.grademax || 10;
      const edit = edits[key];
      const trackable = item.stableId !== false;
      if (hasGrade(item)) {
        return {
          key,
          name: item.itemname ?? '',
          group: groupOf.get(item.id) ?? null,
          value: item.graderaw,
          min,
          max,
          grade10: toTen(item.graderaw as number, min, max),
          source: 'moodle' as const,
          editable: false,
          moodleItemId: trackable ? item.id : undefined,
          feedback: item.feedback,
        };
      }
      const manual = trackable && edit ? edit : null;
      return {
        key,
        name: item.itemname ?? '',
        group: groupOf.get(item.id) ?? null,
        value: manual ? manual.value : null,
        min: manual ? 0 : min,
        max: manual ? manual.max : max,
        grade10: manual ? toTen(manual.value, 0, manual.max) : null,
        source: manual ? ('manual' as const) : ('none' as const),
        // Matéria fechada no Moodle: o que sobrou sem nota não pesa (substitutiva, bônus).
        editable: trackable && !moodle?.isFinal,
        moodleItemId: trackable ? item.id : undefined,
        feedback: item.feedback,
      };
    });
    const weightOf = new Map(moodleEntries.map((e) => [e.key, e.weight]));
    entries = base.map((b) => ({
      key: b.key,
      weight: weightOf.get(b.key) ?? null,
      grade10: b.grade10,
    }));
  } else if (mode === 'custom' && plan) {
    const linked = sameCourse(plan, moodle) ? new Map(mItems.map((i) => [i.id, i])) : new Map();
    base = plan.items.map((item: CustomItem) => {
      const m = item.moodleItemId !== undefined ? linked.get(item.moodleItemId) : undefined;
      if (m && hasGrade(m)) {
        const min = m.grademin ?? 0;
        const max = m.grademax || 10;
        return {
          key: item.id,
          name: item.name,
          group: null,
          value: m.graderaw,
          min,
          max,
          grade10: toTen(m.graderaw as number, min, max),
          source: 'moodle' as const,
          editable: false,
          moodleItemId: item.moodleItemId,
          feedback: m.feedback,
        };
      }
      return {
        key: item.id,
        name: item.name,
        group: null,
        value: item.grade ? item.grade.value : null,
        min: 0,
        max: item.grade ? item.grade.max : item.max,
        grade10: item.grade ? toTen(item.grade.value, 0, item.grade.max) : null,
        source: item.grade ? ('manual' as const) : ('none' as const),
        editable: true,
        moodleItemId: item.moodleItemId,
      };
    });
    entries = plan.items.map((item, i) => ({
      key: item.id,
      weight: Number.isFinite(item.weight) ? item.weight : 0,
      grade10: base[i].grade10,
    }));
  }

  // Os números de verdade nunca levam a simulação; ela só aparece como projeção, e só
  // em avaliação sem nota (se o professor lançou no meio da simulação, vale a dele).
  const sim = simulateGrades(entries);
  const activeOverrides: Record<string, number> = {};
  for (const entry of entries) {
    const value = overrides[entry.key];
    // Peso 0 (substitutiva, bônus) não muda nada: não entra na simulação.
    if (
      entry.grade10 === null &&
      (sim.weights[entry.key] ?? 0) > 0 &&
      typeof value === 'number' &&
      Number.isFinite(value)
    ) {
      activeOverrides[entry.key] = value;
    }
  }
  const simulating = Object.keys(activeOverrides).length > 0;
  const projection = simulating ? simulateGrades(entries, { overrides: activeOverrides }) : null;
  const hasManual = base.some((b) => b.source === 'manual');

  // Sem nada manual, os pontos de cada avaliação vêm do próprio Moodle quando ele manda
  // (respeita agregações que o app não reproduz); senão, nota × peso.
  const contributionOf = new Map(
    mItems.map((i) => [String(i.id), parsePercent(i.contributionToCourseTotal)])
  );
  const useMoodleNumbers = mode === 'moodle' && !hasManual;
  const items: ResolvedItem[] = base.map((b) => {
    const weightPct = sim.weights[b.key] ?? 0;
    const contribution = contributionOf.get(b.key);
    const computed = b.grade10 !== null ? (b.grade10 * weightPct) / 100 : null;
    const points =
      useMoodleNumbers &&
      b.source === 'moodle' &&
      contribution !== null &&
      contribution !== undefined
        ? contribution / 10
        : computed;
    const simulated10 = activeOverrides[b.key] ?? null;
    const simulatedPoints = simulated10 !== null ? (simulated10 * weightPct) / 100 : null;
    return { ...b, weightPct, points, simulated10, simulatedPoints };
  });

  const graded = items.filter((i) => i.points !== null);
  const earnedPoints =
    graded.length > 0 ? graded.reduce((acc, i) => acc + (i.points ?? 0), 0) : null;
  const partialAverage =
    mode === 'empty' ? total : useMoodleNumbers && total !== null ? total : sim.currentAverage;
  const isFinal = mode === 'moodle' && !hasManual && Boolean(moodle?.isFinal);

  return {
    mode,
    items,
    hasManual,
    sim,
    partialAverage,
    // Fechada: o total é a nota final do Moodle, mesmo que as contribuições dele somem um
    // pouco diferente (arredondamento por item).
    earnedPoints: mode === 'empty' ? null : isFinal && total !== null ? total : earnedPoints,
    projectedPoints: projection && mode !== 'empty' ? projection.earnedPoints : null,
    projection: mode !== 'empty' ? projection : null,
    moodleTotal: total,
    isFinal,
    passed: isFinal && partialAverage !== null ? partialAverage >= PASSING_GRADE - 1e-9 : null,
    moodleHasWeights,
    moodleItemCount: mItems.length,
  };
}

/** Itens do Moodle viram avaliações próprias (pesos efetivos, ligação e notas manuais). */
export function seedCustomItems(resolved: ResolvedGrades, newId: () => string): CustomItem[] {
  return resolved.items.map((item) => ({
    id: newId(),
    name: item.name.slice(0, 80),
    weight: Math.round(item.weightPct * 100) / 100,
    max: item.max || 10,
    // Nota do Moodle segue pela ligação; sem ligação possível, vira nota própria.
    grade:
      item.value !== null &&
      (item.source === 'manual' || (item.source === 'moodle' && item.moodleItemId === undefined))
        ? {
            value: item.value - item.min,
            max: item.max - item.min || 10,
            editedAt: Date.now(),
          }
        : null,
    moodleItemId: item.moodleItemId,
  }));
}

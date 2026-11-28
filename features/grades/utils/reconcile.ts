import type { MoodleSubjectGrades } from '@/features/moodle/hooks/use-moodle-store';
import { toTen } from '@/features/moodle/utils/grade-simulator';
import type { GradeNotice, GradePlan } from '../types';

/** Edição de um item que sumiu do Moodle só é descartada depois disso (sync parcial, ajuste do professor). */
export const MISSING_GRACE_MS = 30 * 24 * 60 * 60 * 1000;
/** Diferença que vale avisar (uma casa decimal, na escala 0..10). */
const NOTICE_THRESHOLD = 0.05;
const MAX_NOTICES = 10;

/**
 * Aplica o que o Moodle acabou de mandar sobre o plano da pessoa. Só deve rodar com uma
 * resposta de verdade (o sync não chama em erro) e nunca com a lista vazia.
 *
 * - O professor lançou nota onde havia nota manual: a manual sai e, se era diferente, fica um aviso.
 * - Item sumiu: a edição fica guardada um tempo antes de sair; a ligação de avaliações próprias nunca é desfeita.
 * - Curso trocou (o do semestre passado deu lugar ao atual): edições e ligações do outro curso não valem.
 *
 * Devolve o mesmo objeto quando nada mudou.
 */
export function reconcilePlan(
  plan: GradePlan,
  moodle: MoodleSubjectGrades,
  now = Date.now()
): GradePlan {
  const items = (moodle.items ?? []).filter((i) => i.itemtype !== 'course' && i.itemname);
  if (items.length === 0) return plan;

  let changed = false;
  let next: GradePlan = plan;

  if (
    plan.courseId !== undefined &&
    moodle.courseId !== undefined &&
    plan.courseId !== moodle.courseId
  ) {
    next = {
      ...next,
      courseId: moodle.courseId,
      gradeEdits: {},
      items: next.items.map(({ moodleItemId: _drop, ...rest }) => rest),
    };
    changed = true;
  } else if (plan.courseId === undefined && moodle.courseId !== undefined) {
    next = { ...next, courseId: moodle.courseId };
    changed = true;
  }

  const byId = new Map(items.map((i) => [i.id, i]));
  const notices: GradeNotice[] = [];
  const notice = (itemKey: string, itemName: string, manual10: number, moodle10: number) => {
    if (Math.abs(manual10 - moodle10) < NOTICE_THRESHOLD) return;
    notices.push({ id: `${plan.key}:${itemKey}:${now}`, itemName, manual10, moodle10, at: now });
  };

  if (Object.keys(next.gradeEdits).length > 0) {
    const edits = { ...next.gradeEdits };
    for (const [key, edit] of Object.entries(edits)) {
      const item = byId.get(Number(key));
      if (!item) {
        if (edit.missingSince === undefined) {
          edits[key] = { ...edit, missingSince: now };
          changed = true;
        } else if (now - edit.missingSince > MISSING_GRACE_MS) {
          delete edits[key];
          changed = true;
        }
        continue;
      }
      if (item.graderaw !== null && item.graderaw !== undefined) {
        notice(
          key,
          item.itemname ?? '',
          toTen(edit.value, 0, edit.max),
          toTen(item.graderaw, item.grademin ?? 0, item.grademax || 10)
        );
        delete edits[key];
        changed = true;
      } else if (edit.missingSince !== undefined) {
        const { missingSince: _gone, ...rest } = edit;
        edits[key] = rest;
        changed = true;
      }
    }
    next = { ...next, gradeEdits: edits };
  }

  if (next.items.some((i) => i.grade && i.moodleItemId !== undefined)) {
    next = {
      ...next,
      items: next.items.map((custom) => {
        if (!custom.grade || custom.moodleItemId === undefined) return custom;
        const item = byId.get(custom.moodleItemId);
        if (!item || item.graderaw === null || item.graderaw === undefined) return custom;
        notice(
          custom.id,
          custom.name,
          toTen(custom.grade.value, 0, custom.grade.max),
          toTen(item.graderaw, item.grademin ?? 0, item.grademax || 10)
        );
        changed = true;
        return { ...custom, grade: null };
      }),
    };
  }

  if (!changed) return plan;
  return {
    ...next,
    notices: [...notices, ...next.notices].slice(0, MAX_NOTICES),
    updatedAt: now,
  };
}

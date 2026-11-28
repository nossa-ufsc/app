import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { MMKV } from 'react-native-mmkv';
import type { MoodleSubjectGrades } from '@/features/moodle/hooks/use-moodle-store';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { generateRandomId } from '@/utils/generate-random-id';
import type { CustomItem, GradePlan, PlanKey } from '../types';
import { planKey } from '../utils/resolve-grades';
import { reconcilePlan } from '../utils/reconcile';

/**
 * Notas e pesos que a pessoa põe à mão, por matéria e semestre. Só no aparelho: nada
 * daqui vai pro servidor. Separado do store do Moodle, que é trocado a cada sync e
 * apagado ao desconectar.
 *
 * Só o app em primeiro plano escreve aqui. A tarefa em segundo plano do Moodle nunca
 * toca neste store, porque ela roda em outro runtime e gravaria o JSON inteiro por cima.
 */

const storage = new MMKV({ id: 'grade-plans' });

const emptyPlan = (key: PlanKey): GradePlan => ({
  key,
  mode: 'moodle',
  gradeEdits: {},
  items: [],
  notices: [],
  updatedAt: Date.now(),
});

const semesterOf = (key: PlanKey) => {
  const raw = key.slice(key.lastIndexOf(':') + 1);
  return raw === 'local' ? null : Number(raw);
};

interface GradePlanState {
  plans: Record<PlanKey, GradePlan>;
  setManualGrade: (
    key: PlanKey,
    moodleItemId: number,
    grade: { value: number; max: number },
    courseId?: number
  ) => void;
  clearManualGrade: (key: PlanKey, moodleItemId: number) => void;
  /** Salva as avaliações próprias (e passa o plano pro modo 'custom'). */
  setCustomItems: (
    key: PlanKey,
    items: CustomItem[],
    opts?: { courseId?: number; adoptedSchemeId?: string }
  ) => void;
  setCustomGrade: (
    key: PlanKey,
    itemId: string,
    grade: { value: number; max: number } | null
  ) => void;
  /** Volta a usar as avaliações do Moodle, levando as notas manuais das avaliações ligadas. */
  revertToMoodle: (key: PlanKey) => void;
  dismissNotice: (key: PlanKey, noticeId: string) => void;
  reconcile: (key: PlanKey, moodle: MoodleSubjectGrades) => void;
  /** Semestre importado: planos sem semestre passam pra ele e os de semestres anteriores saem. */
  onSemester: (semester: number) => void;
  clearAll: () => void;
}

export const useGradePlanStore = create<GradePlanState>()(
  persist(
    (set) => {
      const update = (key: PlanKey, fn: (plan: GradePlan) => GradePlan | null) =>
        set((state) => {
          const current = state.plans[key] ?? emptyPlan(key);
          const next = fn(current);
          const plans = { ...state.plans };
          if (next) plans[key] = next;
          else delete plans[key];
          return { plans };
        });

      return {
        plans: {},

        setManualGrade: (key, moodleItemId, grade, courseId) =>
          update(key, (plan) => ({
            ...plan,
            // Edições de outro curso (o do semestre passado) não valem mais.
            gradeEdits:
              courseId !== undefined && plan.courseId !== undefined && plan.courseId !== courseId
                ? { [moodleItemId]: { ...grade, editedAt: Date.now() } }
                : { ...plan.gradeEdits, [moodleItemId]: { ...grade, editedAt: Date.now() } },
            courseId: courseId ?? plan.courseId,
            updatedAt: Date.now(),
          })),

        clearManualGrade: (key, moodleItemId) =>
          update(key, (plan) => {
            const gradeEdits = { ...plan.gradeEdits };
            delete gradeEdits[moodleItemId];
            return { ...plan, gradeEdits, updatedAt: Date.now() };
          }),

        setCustomItems: (key, items, opts) =>
          update(key, (plan) => ({
            ...plan,
            mode: 'custom',
            items,
            gradeEdits: {},
            courseId: opts?.courseId ?? plan.courseId,
            adoptedSchemeId: opts?.adoptedSchemeId ?? plan.adoptedSchemeId,
            updatedAt: Date.now(),
          })),

        setCustomGrade: (key, itemId, grade) =>
          update(key, (plan) => ({
            ...plan,
            items: plan.items.map((item) =>
              item.id === itemId
                ? { ...item, grade: grade ? { ...grade, editedAt: Date.now() } : null }
                : item
            ),
            updatedAt: Date.now(),
          })),

        revertToMoodle: (key) =>
          update(key, (plan) => {
            const gradeEdits: GradePlan['gradeEdits'] = {};
            for (const item of plan.items) {
              if (item.grade && item.moodleItemId !== undefined && item.moodleItemId > 0) {
                gradeEdits[item.moodleItemId] = item.grade;
              }
            }
            return {
              ...plan,
              mode: 'moodle',
              items: [],
              gradeEdits,
              adoptedSchemeId: undefined,
              updatedAt: Date.now(),
            };
          }),

        dismissNotice: (key, noticeId) =>
          update(key, (plan) => ({
            ...plan,
            notices: plan.notices.filter((n) => n.id !== noticeId),
          })),

        reconcile: (key, moodle) =>
          set((state) => {
            const plan = state.plans[key];
            if (!plan) return state;
            const next = reconcilePlan(plan, moodle);
            return next === plan ? state : { plans: { ...state.plans, [key]: next } };
          }),

        onSemester: (semester) =>
          set((state) => {
            const plans: Record<PlanKey, GradePlan> = {};
            for (const [key, plan] of Object.entries(state.plans)) {
              const planSemester = semesterOf(key);
              if (planSemester === null) {
                const target = `${key.slice(0, key.lastIndexOf(':'))}:${semester}`;
                if (!state.plans[target] && !plans[target])
                  plans[target] = { ...plan, key: target };
              } else if (planSemester >= semester) {
                plans[key] = plan;
              }
            }
            return { plans };
          }),

        clearAll: () => set({ plans: {} }),
      };
    },
    {
      name: 'grade-plans',
      version: 1,
      storage: createJSONStorage(() => ({
        getItem: (name: string) => storage.getString(name) ?? null,
        setItem: (name: string, value: string) => storage.set(name, value),
        removeItem: (name: string) => storage.delete(name),
      })),
      partialize: (state) => ({ plans: state.plans }),
    }
  )
);

export const currentPlanKey = (subjectId: string) =>
  planKey(subjectId, useEnvironmentStore.getState().semester);

/** Chave e plano da matéria no semestre atual. */
export const useGradePlan = (subjectId: string) => {
  const semester = useEnvironmentStore((s) => s.semester);
  const key = planKey(subjectId, semester);
  const plan = useGradePlanStore((s) => s.plans[key]) ?? null;
  return { key, plan };
};

/** Chamado pelo sync de detalhes da matéria (só em primeiro plano). */
export const reconcileSubjectGradePlan = (subjectId: string, moodle: MoodleSubjectGrades) =>
  useGradePlanStore.getState().reconcile(currentPlanKey(subjectId), moodle);

export const newCustomItemId = () => `${Date.now().toString(36)}-${generateRandomId()}`;

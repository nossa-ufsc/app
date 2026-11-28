import { PASSING_GRADE } from '@/features/moodle/utils/grade-simulator';

/**
 * Regras de nota da UFSC (Resolução 17/CUn/97):
 * - a nota final vai pro histórico arredondada pro meio ponto mais próximo (5,75 → 6,0;
 *   5,7 → 5,5), e passa com 6,0;
 * - com frequência suficiente e média entre 3,0 e 5,5, dá direito à recuperação, e a nota
 *   final vira a média entre a média do semestre e a nota da recuperação.
 *
 * Nem toda matéria tem recuperação (estágio, TCC e algumas práticas não têm), por isso a
 * tela sempre fala "se a matéria tiver".
 */

export const RECOVERY_MIN = 3;
export const RECOVERY_MAX = 5.5;

/** Como a nota aparece no histórico. */
export const roundUfsc = (value: number) => Math.round(value * 2 + 1e-9) / 2;

export type GradeOutcome = 'passed' | 'recovery' | 'failed';

/** O que acontece com essa média no fim do semestre (sem contar faltas). */
export const outcomeOf = (average: number): GradeOutcome => {
  if (average >= PASSING_GRADE - 1e-9) return 'passed';
  const rounded = roundUfsc(average);
  return rounded >= RECOVERY_MIN && rounded <= RECOVERY_MAX ? 'recovery' : 'failed';
};

/**
 * Nota mínima na recuperação pra passar: (média + recuperação) / 2 tem que chegar em
 * 5,75, que vira 6,0. A média entra como vai pro histórico (5,7 conta como 5,5), pra não
 * prometer menos que o necessário.
 */
export const recoveryNeeded = (average: number) =>
  Math.min(10, Math.max(0, 2 * PASSING_GRADE - roundUfsc(average)));

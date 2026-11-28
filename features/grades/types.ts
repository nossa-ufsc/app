import type { GradeSimulationResult } from '@/features/moodle/utils/grade-simulator';

/**
 * Notas que a pessoa põe à mão. Ficam só no aparelho, separadas do que vem do Moodle
 * (que é trocado inteiro a cada sync). A tela junta as duas coisas em `resolveGrades`.
 */

/** `subject.id` + semestre do CAGR (ou 'local' sem CAGR): quem refaz a matéria começa do zero. */
export type PlanKey = string;

export interface ManualGrade {
  /** Na escala da avaliação (0..max). */
  value: number;
  max: number;
  editedAt: number;
}

export interface GradeEdit extends ManualGrade {
  /** Quando o item sumiu do Moodle; a edição só é descartada depois de um tempo sumido. */
  missingSince?: number;
}

export interface CustomItem {
  /** uuid local */
  id: string;
  name: string;
  /** Peso relativo; a conta normaliza para 100. */
  weight: number;
  max: number;
  grade: ManualGrade | null;
  /** Avaliação do Moodle correspondente: se ela tiver nota, vale a do Moodle. */
  moodleItemId?: number;
}

export interface GradeNotice {
  id: string;
  itemName: string;
  manual10: number;
  moodle10: number;
  at: number;
}

export interface GradePlan {
  key: PlanKey;
  /**
   * 'moodle': as avaliações vêm do Moodle e a pessoa só preenche nota onde ainda não tem.
   * 'custom': a pessoa montou as avaliações e os pesos.
   */
  mode: 'moodle' | 'custom';
  /** Curso do Moodle a que as edições e ligações se referem. */
  courseId?: number;
  /** mode 'moodle': nota manual por id do item no Moodle. */
  gradeEdits: Record<string, GradeEdit>;
  /** mode 'custom' */
  items: CustomItem[];
  notices: GradeNotice[];
  /** Sugestão da turma que a pessoa usou (id do Convex). */
  adoptedSchemeId?: string;
  updatedAt: number;
}

export type GradeSource = 'moodle' | 'manual' | 'none';

export interface ResolvedGroup {
  key: string;
  name: string;
  weightLabel: string | null;
}

export interface ResolvedItem {
  key: string;
  name: string;
  group: ResolvedGroup | null;
  /** Peso no curso já normalizado (soma 100). */
  weightPct: number;
  /** Valor na escala da avaliação, pra editar. */
  value: number | null;
  min: number;
  max: number;
  grade10: number | null;
  /** Pontos que a avaliação soma na nota final (0..10). */
  points: number | null;
  /** Nota de mentira da simulação (só quando a avaliação ainda não tem nota). */
  simulated10: number | null;
  simulatedPoints: number | null;
  source: GradeSource;
  /** Dá pra pôr nota à mão (o Moodle ainda não lançou e o item é rastreável). */
  editable: boolean;
  moodleItemId?: number;
  feedback?: string;
}

export interface ResolvedGrades {
  /** 'empty': não há avaliações (Moodle sem itens e nada montado). */
  mode: 'moodle' | 'custom' | 'empty';
  items: ResolvedItem[];
  hasManual: boolean;
  sim: GradeSimulationResult;
  /** Número grande da tela: média do que já tem nota. */
  partialAverage: number | null;
  /** Soma das barras da régua (0..10). */
  earnedPoints: number | null;
  /** Com a simulação: quanto fecharia (pontos reais + simulados). */
  projectedPoints: number | null;
  projection: GradeSimulationResult | null;
  /** Total do Moodle em 0..10, sempre como referência. */
  moodleTotal: number | null;
  /** Fechada pelo Moodle (sem nota manual no meio). */
  isFinal: boolean;
  passed: boolean | null;
  /** O Moodle tem avaliações com peso (no modo custom, oferece voltar pros pesos dele). */
  moodleHasWeights: boolean;
  moodleItemCount: number;
}

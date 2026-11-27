import type { Infer } from 'convex/values';
import type { campusValidator } from '../validators';
import type { ParsedSubject } from './cagr';

export type Campus = Infer<typeof campusValidator>;

/**
 * Sigla de centro do CAGR → campus. Vale para o `codigoCentro` do curso
 * (`getInformacaoAluno`) e para o `localizacaoCentro` de cada aula da grade.
 * Os códigos de local fora de Florianópolis (CTJ, CBS, CTS, BLN) foram conferidos no
 * Cadastro de Turmas público em 2026-11. Os demais são as siglas oficiais dos centros.
 * Centro desconhecido cai em Florianópolis, então só os de fora precisam estar aqui.
 */
const CENTER_CAMPUS: Record<string, Campus> = {
  // Araranguá: Centro de Ciências, Tecnologias e Saúde
  CTS: 'ararangua',
  ARA: 'ararangua',
  // Blumenau: Centro Tecnológico, de Ciências Exatas e Educação
  CTE: 'blumenau',
  BLN: 'blumenau',
  BNU: 'blumenau',
  // Curitibanos: Centro de Ciências Rurais
  CCR: 'curitibanos',
  CBS: 'curitibanos',
  // Joinville: Centro Tecnológico de Joinville
  CTJ: 'joinville',
  JOI: 'joinville',
  // Florianópolis (listados só para não gerar aviso de sigla desconhecida)
  CCA: 'florianopolis',
  CCB: 'florianopolis',
  CCE: 'florianopolis',
  CCJ: 'florianopolis',
  CCS: 'florianopolis',
  CDS: 'florianopolis',
  CED: 'florianopolis',
  CFH: 'florianopolis',
  CFM: 'florianopolis',
  CSE: 'florianopolis',
  CTC: 'florianopolis',
  FLO: 'florianopolis',
};

/** Espaços compartilhados (AUX) não dizem nada sobre o campus. */
const NEUTRAL_CENTERS = new Set(['', 'AUX']);

export const DEFAULT_CAMPUS: Campus = 'florianopolis';

export function campusFromCenter(center: string | null | undefined): Campus | null {
  return CENTER_CAMPUS[(center ?? '').trim().toUpperCase()] ?? null;
}

/** Campus em que a maior parte das aulas da lista acontece, ou null sem pista. */
export function campusFromSchedule(subjects: Pick<ParsedSubject, 'schedule'>[]): Campus | null {
  const counts = new Map<Campus, number>();
  for (const subject of subjects) {
    for (const slot of subject.schedule) {
      const campus = campusFromCenter(slot.center);
      if (campus) counts.set(campus, (counts.get(campus) ?? 0) + 1);
    }
  }
  let best: Campus | null = null;
  let bestCount = 0;
  for (const [campus, count] of counts) {
    if (count > bestCount) [best, bestCount] = [campus, count];
  }
  return best;
}

/**
 * Campus de vínculo: o do centro do curso; sem ele, onde a pessoa tem a maior parte das
 * aulas; sem nenhuma pista, Florianópolis. Nunca vem do app.
 */
export function inferHomeCampus(
  courseCenter: string | undefined,
  subjects: Pick<ParsedSubject, 'schedule'>[]
): Campus {
  const fromCourse = campusFromCenter(courseCenter);
  if (fromCourse) return fromCourse;
  if (courseCenter && !NEUTRAL_CENTERS.has(courseCenter.trim().toUpperCase())) {
    console.warn('Centro do CAGR sem campus mapeado:', courseCenter);
  }
  return campusFromSchedule(subjects) ?? DEFAULT_CAMPUS;
}

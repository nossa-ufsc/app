import type { FunctionReturnType } from 'convex/server';
import type { api } from '@/convex/_generated/api';
import type { Subject, SubjectTime } from '@/types';

/** Uma turma do catálogo (`courseCatalog.search`). */
export type CatalogOffering = FunctionReturnType<typeof api.courseCatalog.search>[number];

const toMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

/** Intervalo máximo entre duas aulas seguidas (o da manhã e o da tarde têm 10 e 20 min). */
const MAX_BREAK_MINUTES = 20;

/** Resultados da busca, uma entrada por disciplina, na ordem em que apareceram. */
export const groupOfferingsBySubject = (offerings: CatalogOffering[]) => {
  const bySubject = new Map<string, { code: string; name: string; offerings: CatalogOffering[] }>();
  for (const offering of offerings) {
    const entry = bySubject.get(offering.subjectCode);
    if (entry) entry.offerings.push(offering);
    else
      bySubject.set(offering.subjectCode, {
        code: offering.subjectCode,
        name: offering.subjectName,
        offerings: [offering],
      });
  }
  return [...bySubject.values()];
};

/** Aulas seguidas no mesmo dia viram um bloco: "Seg 13:30–16:00 · Qua 15:10–18:00". */
export const summarizeOfferingSchedule = (
  schedule: Pick<SubjectTime, 'weekDay' | 'startTime' | 'endTime'>[],
  weekdayAbbr: string[]
): string => {
  const sorted = [...schedule].sort(
    (a, b) => a.weekDay - b.weekDay || toMinutes(a.startTime) - toMinutes(b.startTime)
  );
  const blocks: { weekDay: number; start: string; end: string }[] = [];
  for (const slot of sorted) {
    const last = blocks[blocks.length - 1];
    if (
      last &&
      last.weekDay === slot.weekDay &&
      toMinutes(slot.startTime) - toMinutes(last.end) <= MAX_BREAK_MINUTES
    ) {
      last.end = slot.endTime;
    } else {
      blocks.push({ weekDay: slot.weekDay, start: slot.startTime, end: slot.endTime });
    }
  }
  return blocks
    .map((block) => `${weekdayAbbr[block.weekDay] ?? ''} ${block.start}–${block.end}`.trim())
    .join(' · ');
};

/** Turma do catálogo → disciplina da grade, no mesmo formato da importada do CAGR. */
export const offeringToSubject = (offering: CatalogOffering): Subject => ({
  id: offering.subjectCode,
  name: offering.subjectName,
  code: offering.subjectCode,
  classGroup: offering.classGroup,
  weeklyClassCount: offering.weeklyClassCount || offering.schedule.length || 1,
  absences: [],
  professors: offering.professors,
  schedule: offering.schedule.map((slot) => ({ ...slot })),
});

import type { Subject } from '@/types';
import type { WidgetClass } from '@/widgets/types';
import { areClassesConsecutive, timeToMinutes } from '@/utils/time-mapping';
import { getActiveSubjects } from '@/utils/subjects';

/**
 * Converte as matérias na semana do widget: índice 0 = domingo, aulas ordenadas
 * e com as aulas seguidas da mesma matéria (o CAGR lista cada 50 min) num bloco só.
 */
export const convertSubjectsToWidgetWeek = (subjects: Subject[] | null): WidgetClass[][] => {
  const week: (WidgetClass & { subjectId: string })[][] = [[], [], [], [], [], [], []];

  getActiveSubjects(subjects ?? []).forEach((subject) => {
    subject.schedule?.forEach((slot) => {
      if (slot?.weekDay == null || slot.weekDay < 0 || slot.weekDay > 6) return;
      if (!slot.startTime || !slot.endTime) return;
      week[slot.weekDay].push({
        subjectId: subject.id,
        name: subject.name,
        code: subject.code,
        // A sala do CAGR muitas vezes já começa pelo centro ("CTC 107").
        place:
          slot.center && !slot.room?.startsWith(slot.center)
            ? [slot.center, slot.room].filter(Boolean).join(' · ')
            : slot.room || slot.center || '',
        start: slot.startTime,
        end: slot.endTime,
      });
    });
  });

  return week.map((day) =>
    day
      .sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start))
      .reduce<typeof day>((blocks, item) => {
        const last = blocks[blocks.length - 1];
        if (
          last &&
          last.subjectId === item.subjectId &&
          areClassesConsecutive(last.end, item.start)
        ) {
          blocks[blocks.length - 1] = { ...last, end: item.end };
        } else {
          blocks.push(item);
        }
        return blocks;
      }, [])
      .map(({ subjectId: _subjectId, ...item }) => item)
  );
};

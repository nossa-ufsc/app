import { Subject } from '@/types';
import {
  getCalendarItems,
  removeCalendarItemsWithoutNotification,
  useCalendarStore,
} from '@/features/calendar/hooks/calendar-store';
import { generateSemesterCalendarFromPlan } from '@/features/calendar/utils/generate-semester-calendar';
import { getSemesterPlan } from '@/features/calendar/hooks/use-semester-plan';
import { rescheduleAllLocalRemindersUnlocked, withScheduleLock } from './local-reminders';

export { withScheduleLock };

/**
 * Regenera as aulas e reagenda todos os lembretes locais. Tarefas/provas só saem se a
 * matéria saiu da grade.
 */
export const rebuildSchedule = (subjects: Subject[]) =>
  withScheduleLock(async () => {
    const subjectIds = new Set(subjects.map((subject) => subject.id));
    const orphanedItemIds = getCalendarItems()
      .filter((item) => !subjectIds.has(item.subject.id))
      .map((item) => item.id);
    if (orphanedItemIds.length > 0) {
      // Os lembretes deles somem no cancelamento geral logo abaixo.
      removeCalendarItemsWithoutNotification(orphanedItemIds);
    }

    // Lê o plano na hora (não do closure): quem chama pode ter acabado de trocar
    // o calendário acadêmico/duração no store.
    const classItems = generateSemesterCalendarFromPlan(subjects, getSemesterPlan());
    useCalendarStore.getState().setClassItems(classItems);

    try {
      await rescheduleAllLocalRemindersUnlocked();
    } catch (error) {
      console.error('Error rebuilding notifications:', error);
    }
  });

export const useRebuildSchedule = () => ({ rebuild: rebuildSchedule });

import type { CalendarItem, Subject } from '@/types';
import { generateRandomId } from '@/utils/generate-random-id';
import { useCalendarStore } from '@/features/calendar/hooks/calendar-store';
import type { MoodleActivity } from '../api/moodle-client';
import { useMoodleStore } from '../hooks/use-moodle-store';

const DAY_MS = 24 * 60 * 60 * 1000;

export const normalizeActivityTitle = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const activitiesLookSimilar = (a: string, b: string) => {
  const na = normalizeActivityTitle(a);
  const nb = normalizeActivityTitle(b);
  if (!na || !nb) return false;
  return na === nb || (na.length >= 6 && nb.includes(na)) || (nb.length >= 6 && na.includes(nb));
};

/**
 * Sincroniza as atividades oficiais do Moodle com a Agenda pessoal (`useCalendarStore`):
 * - Dedup por `externalId` (atualiza data/título se o professor alterar no Moodle);
 * - Dedup com itens manuais da mesma matéria (±1 dia + título parecido);
 * - Respeita `dismissedActivityIds` caso o aluno tenha removido o item manualmente.
 */
export const syncMoodleActivitiesToCalendar = (
  subject: Subject,
  activities: MoodleActivity[]
): { added: number; updated: number; skipped: number } => {
  const moodleState = useMoodleStore.getState();
  if (!moodleState.autoSyncCalendar) {
    return { added: 0, updated: 0, skipped: activities.length };
  }

  const dismissed = new Set(moodleState.dismissedActivityIds);
  const calendarStore = useCalendarStore.getState();
  const existingItems = calendarStore.items;
  const now = Date.now();

  let added = 0;
  let updated = 0;
  let skipped = 0;

  for (const act of activities) {
    if (dismissed.has(act.externalId)) {
      skipped++;
      continue;
    }

    // 1) Já existe item importado com o mesmo externalId: atualiza se mudou.
    const byExternal = existingItems.find((item) => item.externalId === act.externalId);
    if (byExternal) {
      const dueDate = new Date(act.dueDate);
      const changed =
        byExternal.title !== act.title ||
        new Date(byExternal.date).getTime() !== dueDate.getTime() ||
        byExternal.type !== act.type ||
        byExternal.url !== act.url;
      if (changed) {
        calendarStore.updateItemWithoutNotification(byExternal.id, {
          title: act.title,
          date: dueDate,
          type: act.type,
          description: act.description,
          url: act.url,
          source: 'moodle',
        });
        updated++;
      } else {
        skipped++;
      }
      continue;
    }

    // Só importa automaticamente eventos futuros (ou de até 24h atrás).
    if (act.dueDate < now - DAY_MS) {
      skipped++;
      continue;
    }

    // 2) Dedup com item manual já cadastrado na mesma matéria (±1 dia + título parecido).
    const manualMatch = existingItems.find((item) => {
      if (item.subject.id !== subject.id && item.subject.code !== subject.code) return false;
      if (item.externalId) return false;
      const diff = Math.abs(new Date(item.date).getTime() - act.dueDate);
      return diff <= DAY_MS && activitiesLookSimilar(item.title, act.title);
    });

    if (manualMatch) {
      // Vincula o externalId sem sobrescrever as personalizações do aluno.
      calendarStore.updateItemWithoutNotification(manualMatch.id, {
        externalId: act.externalId,
        source: 'moodle',
        url: act.url ?? manualMatch.url,
      });
      updated++;
      continue;
    }

    // 3) Novo item oficial do Moodle na Agenda pessoal.
    const newItem: CalendarItem = {
      id: generateRandomId(),
      title: act.title,
      description: act.description,
      date: new Date(act.dueDate),
      subject,
      type: act.type,
      source: 'moodle',
      externalId: act.externalId,
      url: act.url,
    };
    calendarStore.addItemWithoutNotification(newItem);
    added++;
  }

  return { added, updated, skipped };
};

import * as Notifications from 'expo-notifications';

import { i18n } from '@/utils/i18n';
import type { MoodleGradeItem } from '../api/moodle-client';
import { useMoodleStore } from '../hooks/use-moodle-store';

export const computeGradeFingerprint = (
  overviewGrade: string | null,
  items: MoodleGradeItem[]
): string => {
  const parts = items
    .filter((i) => i.graderaw !== null && i.graderaw !== undefined)
    .map((i) => `${i.id}:${i.graderaw}`)
    .sort();
  return `${overviewGrade ?? ''}|${parts.join(',')}`;
};

/**
 * Compara o fingerprint atual das notas com o último conhecido para a matéria.
 * - `notify: false` (padrão em foreground): apenas atualiza o baseline sem notificar,
 *   pois o aluno já está com o app aberto.
 * - `notify: true` (usado pelo `expo-background-task`): se houve nota nova/alterada
 *   com o app fechado, agenda uma notificação local (mantendo notas 100% privadas).
 */
export async function syncGradeFingerprintAndMaybeNotify(params: {
  subjectId: string;
  subjectName: string;
  overviewGrade: string | null;
  items: MoodleGradeItem[];
  notify?: boolean;
}): Promise<boolean> {
  const store = useMoodleStore.getState();
  const nextFingerprint = computeGradeFingerprint(params.overviewGrade, params.items);
  const prevFingerprint = store.knownGradeFingerprints[params.subjectId];

  if (nextFingerprint === '|') return false;

  // Primeiro snapshot desta matéria: apenas grava o baseline sem notificar.
  if (prevFingerprint === undefined) {
    store.setKnownGradeFingerprint(params.subjectId, nextFingerprint);
    return false;
  }

  if (prevFingerprint === nextFingerprint) {
    return false;
  }

  store.setKnownGradeFingerprint(params.subjectId, nextFingerprint);
  if (!params.notify) return false;

  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') return false;

    const body = params.overviewGrade
      ? i18n.t('moodle.gradeAlert.bodyWithAverage', {
          subject: params.subjectName,
          average: params.overviewGrade,
        })
      : i18n.t('moodle.gradeAlert.body', { subject: params.subjectName });

    await Notifications.scheduleNotificationAsync({
      content: {
        title: i18n.t('moodle.gradeAlert.title'),
        body,
        data: {
          subjectId: params.subjectId,
          source: 'moodle_grade',
          // Tocar abre a tela de notas da matéria.
          url: `/grades/${encodeURIComponent(params.subjectId)}`,
        },
      },
      trigger: null,
    });
    return true;
  } catch (error) {
    console.warn('Failed to schedule local Moodle grade notification:', error);
    return false;
  }
}

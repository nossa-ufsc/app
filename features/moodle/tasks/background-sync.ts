import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { useMoodleStore } from '../hooks/use-moodle-store';
import { syncMoodleOverview } from '../hooks/use-moodle-sync';

export const MOODLE_BACKGROUND_SYNC_TASK = 'nossa-ufsc-moodle-sync';

/** Intervalo mínimo entre execuções em segundo plano: 2 horas (respeita os servidores da UFSC). */
const BACKGROUND_MIN_INTERVAL_MINUTES = 120;
const BACKGROUND_THROTTLE_MS = BACKGROUND_MIN_INTERVAL_MINUTES * 60 * 1000;

/** Janela silenciosa de madrugada (00h–06h): evita carga desnecessária na UFSC e alertas de madrugada. */
const isQuietHours = () => {
  const hour = new Date().getHours();
  return hour >= 0 && hour < 6;
};

try {
  if (!TaskManager.isTaskDefined(MOODLE_BACKGROUND_SYNC_TASK)) {
    TaskManager.defineTask(MOODLE_BACKGROUND_SYNC_TASK, async () => {
      try {
        if (isQuietHours()) {
          return BackgroundTask.BackgroundTaskResult.Success;
        }

        const env = useEnvironmentStore.getState();
        const moodle = useMoodleStore.getState();

        if (
          !env.isAuthenticated ||
          env.isGuest ||
          !moodle.isConnected ||
          moodle.tokenExpired ||
          (env.subjects?.length ?? 0) === 0
        ) {
          return BackgroundTask.BackgroundTaskResult.Success;
        }

        // Se o aluno já sincronizou em foreground há menos de 2 horas, não bate na UFSC de novo.
        if (
          moodle.lastSyncedAt !== null &&
          Date.now() - moodle.lastSyncedAt < BACKGROUND_THROTTLE_MS
        ) {
          return BackgroundTask.BackgroundTaskResult.Success;
        }

        await syncMoodleOverview({
          force: true,
          notifyGrades: true,
          lightweight: true,
        });

        return BackgroundTask.BackgroundTaskResult.Success;
      } catch (error) {
        console.warn('Moodle background sync failed:', error);
        return BackgroundTask.BackgroundTaskResult.Failed;
      }
    });
  }
} catch {
  // Módulo nativo ausente em dev builds compilados antes de instalar `expo-background-task`.
}

export async function registerMoodleBackgroundSync(): Promise<void> {
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) return;

    const alreadyRegistered = await TaskManager.isTaskRegisteredAsync(
      MOODLE_BACKGROUND_SYNC_TASK
    );
    if (alreadyRegistered) return;

    await BackgroundTask.registerTaskAsync(MOODLE_BACKGROUND_SYNC_TASK, {
      minimumInterval: BACKGROUND_MIN_INTERVAL_MINUTES,
    });
  } catch {
    // Ignora silenciosamente se o módulo nativo ainda não foi incluído no build atual.
  }
}

export async function unregisterMoodleBackgroundSync(): Promise<void> {
  try {
    const alreadyRegistered = await TaskManager.isTaskRegisteredAsync(
      MOODLE_BACKGROUND_SYNC_TASK
    );
    if (!alreadyRegistered) return;
    await BackgroundTask.unregisterTaskAsync(MOODLE_BACKGROUND_SYNC_TASK);
  } catch {
    // Ignora silenciosamente se o módulo nativo ainda não foi incluído no build atual.
  }
}

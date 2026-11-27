import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { useConvexAuth, useMutation } from 'convex/react';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { api } from '@/convex/_generated/api';
import { i18n } from '@/utils/i18n';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { ensureNotificationChannels } from './channels';
import { getInstallationId } from './installation-id';

/**
 * Registra este aparelho para push da comunidade. Não pede permissão (isso fica para o
 * momento certo no app): só registra se ela já foi concedida. Roda de novo quando o app volta
 * ao primeiro plano (a pessoa pode ter liberado nos Ajustes) e quando o token muda.
 * Com as notificações desligadas no app, o aparelho sai do servidor.
 */
export function usePushRegistration() {
  const { isAuthenticated } = useConvexAuth();
  const isGuest = useEnvironmentStore((state) => state.isGuest);
  const notificationsEnabled = useEnvironmentStore((state) => state.notificationsEnabled);
  const registerDevice = useMutation(api.push.registerDevice);
  const unregisterDevice = useMutation(api.push.unregisterDevice);

  const active = isAuthenticated && !isGuest && Device.isDevice && Platform.OS !== 'web';

  useEffect(() => {
    if (!active) return;

    if (!notificationsEnabled) {
      unregisterDevice({ installationId: getInstallationId() }).catch((error) =>
        console.warn('Push: falha ao remover o aparelho', error)
      );
      return;
    }

    let cancelled = false;
    const register = async () => {
      try {
        const { status } = await Notifications.getPermissionsAsync();
        if (status !== 'granted' || cancelled) return;

        await ensureNotificationChannels();
        const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
        const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
        if (cancelled) return;

        await registerDevice({
          token,
          installationId: getInstallationId(),
          platform: Platform.OS === 'ios' ? 'ios' : 'android',
          locale: i18n.language,
        });
      } catch (error) {
        console.warn('Push: falha ao registrar o aparelho', error);
      }
    };

    register();
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') register();
    });
    const tokenListener = Notifications.addPushTokenListener(() => register());

    return () => {
      cancelled = true;
      appState.remove();
      tokenListener.remove();
    };
  }, [active, notificationsEnabled, registerDevice, unregisterDevice]);
}

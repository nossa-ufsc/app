import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';
import * as Notifications from 'expo-notifications';

type PermissionState = { granted: boolean; canAskAgain: boolean } | null;

/**
 * Estado real da permissão de notificações no sistema. O switch do app pode estar
 * ligado com a permissão negada (ex.: "Não permitir" no primeiro pedido); aí os
 * lembretes não chegam e a tela precisa dizer isso. Atualiza ao voltar dos Ajustes.
 */
export const useNotificationPermission = () => {
  const [state, setState] = useState<PermissionState>(null);

  const refresh = useCallback(async () => {
    try {
      const { granted, canAskAgain } = await Notifications.getPermissionsAsync();
      setState({ granted, canAskAgain });
    } catch {
      setState(null);
    }
  }, []);

  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  /** Pede de novo se o sistema ainda deixa; senão, abre os ajustes do app. */
  const fix = useCallback(async () => {
    if (state?.canAskAgain) {
      await Notifications.requestPermissionsAsync();
      await refresh();
    } else {
      await Linking.openSettings();
    }
  }, [refresh, state?.canAskAgain]);

  return { blocked: state !== null && !state.granted, canAskAgain: !!state?.canAskAgain, fix };
};

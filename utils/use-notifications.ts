import * as Notifications from 'expo-notifications';
import { useEffect, useRef, useState } from 'react';
import { useEnvironmentStore } from './use-environment-store';
import { SavedEvent } from '@/types';
import { ensureNotificationChannels } from '@/features/notifications/channels';
import { scheduleCalendarItemReminder, scheduleSavedEventReminder } from './local-reminders';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export const useNotifications = () => {
  const [notification, setNotification] = useState<Notifications.Notification>();
  const notificationListener = useRef<Notifications.EventSubscription>(null);
  const notificationsEnabled = useEnvironmentStore((state) => state.notificationsEnabled);

  useEffect(() => {
    if (!notificationsEnabled) return;

    registerForPushNotificationsAsync();

    notificationListener.current = Notifications.addNotificationReceivedListener((notification) => {
      setNotification(notification);
    });

    // Toque na notificação: tratado só em `useNotificationNavigation` (layout autenticado).

    return () => {
      if (notificationListener.current) {
        notificationListener.current.remove();
      }
    };
  }, [notificationsEnabled]);

  const scheduleCalendarItemNotification = (title: string, description: string, date: Date) =>
    scheduleCalendarItemReminder(title, description, date);

  const scheduleSavedEventNotification = (snapshot: SavedEvent['snapshot'], date: Date) =>
    scheduleSavedEventReminder(snapshot, date);

  const cancelNotification = async (notificationId: string) => {
    console.info('Calendar Item Notification cancelled', {
      notificationId,
    });
    await Notifications.cancelScheduledNotificationAsync(notificationId);
  };

  return {
    notification,
    scheduleCalendarItemNotification,
    scheduleSavedEventNotification,
    cancelNotification,
  };
};

/** Já pedimos nesta sessão (o hook monta em várias telas ao mesmo tempo). */
let askedThisSession = false;

async function registerForPushNotificationsAsync() {
  await ensureNotificationChannels();

  const { status: existingStatus, canAskAgain } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;

  // Só pede depois do login, quando os lembretes das aulas fazem sentido, e uma vez
  // por sessão: antes o pedido aparecia na primeira tela do onboarding e de novo
  // logo após entrar, gastando as duas chances que o Android dá.
  const signedIn = useEnvironmentStore.getState().isAuthenticated;
  if (existingStatus !== 'granted' && canAskAgain && signedIn && !askedThisSession) {
    askedThisSession = true;
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  if (finalStatus !== 'granted') {
    return null;
  }
}

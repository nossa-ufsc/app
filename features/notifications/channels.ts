import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';
import { i18n } from '@/utils/i18n';

/**
 * Canais do Android, um por categoria de push (a pessoa pode silenciar cada um nos ajustes do
 * sistema). Push com um `channelId` que não existe no aparelho não aparece: todo canal usado em
 * `convex/notifications.ts` precisa estar aqui e ser criado antes de registrar o token.
 */
const CHANNELS = [
  { id: 'default', nameKey: 'settings.communityPush.channelDefault' },
  { id: 'replies', nameKey: 'settings.communityPush.replies' },
  { id: 'votes', nameKey: 'settings.communityPush.votes' },
  { id: 'classroom', nameKey: 'settings.communityPush.classroom' },
] as const;

export async function ensureNotificationChannels() {
  if (Platform.OS !== 'android') return;
  await Promise.all(
    CHANNELS.map((channel) =>
      Notifications.setNotificationChannelAsync(channel.id, {
        name: i18n.t(channel.nameKey),
        importance: AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#FF231F7C',
      })
    )
  );
}

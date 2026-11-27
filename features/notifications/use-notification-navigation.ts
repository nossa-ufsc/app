import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';

/** Toques já tratados: o hook pode devolver a mesma resposta de novo ao remontar. */
const handled = new Set<string>();

/**
 * Único lugar que abre a tela de um push tocado, com o app aberto ou fechado. O servidor manda
 * a rota em `data.url` (ex.: `/post/<id>?comment=<id>`). Montado no layout autenticado, então
 * só navega depois do login carregado.
 */
export function useNotificationNavigation(enabled: boolean) {
  const response = Notifications.useLastNotificationResponse();

  useEffect(() => {
    if (!enabled || !response) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;

    const id = response.notification.request.identifier;
    if (handled.has(id)) return;
    handled.add(id);
    Notifications.clearLastNotificationResponse();

    const url = response.notification.request.content.data?.url;
    // Só rotas internas: nada de abrir link externo vindo do push.
    if (typeof url === 'string' && url.startsWith('/') && !url.startsWith('//')) {
      router.push(url as never);
    }
  }, [enabled, response]);
}

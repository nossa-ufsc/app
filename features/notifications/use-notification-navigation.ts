import * as Notifications from 'expo-notifications';
import { router, usePathname } from 'expo-router';
import { useEffect } from 'react';

/** Toques já tratados: o hook pode devolver a mesma resposta de novo ao remontar. */
const handled = new Set<string>();

/** Telas que não podem ser cobertas: o toque espera a pessoa sair delas. */
const BLOCKING_PATHS = new Set(['/profile-setup']);

const safeDecode = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

function parseUrl(url: string) {
  const [path, query = ''] = url.split('?', 2);
  const params: Record<string, string> = {};
  for (const pair of query.split('&')) {
    if (!pair) continue;
    const [key, value = ''] = pair.split('=', 2);
    params[safeDecode(key)] = safeDecode(value);
  }
  return { path: safeDecode(path), params };
}

/**
 * Único lugar que abre a tela de um push ou lembrete tocado, com o app aberto ou fechado. A rota
 * vem em `data.url` (ex.: `/post/<id>?comment=<id>`). Renderizado só no layout autenticado, então
 * só navega depois do login carregado; um toque feito antes espera ali.
 */
function useNotificationNavigation() {
  const response = Notifications.useLastNotificationResponse();
  const pathname = usePathname();

  useEffect(() => {
    if (!response) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    if (BLOCKING_PATHS.has(pathname)) return;

    const id = response.notification.request.identifier;
    if (handled.has(id)) return;
    handled.add(id);
    Notifications.clearLastNotificationResponse();

    const url = response.notification.request.content.data?.url;
    // Só rotas internas: nada de abrir link externo vindo do push.
    if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')) return;

    const { path, params } = parseUrl(url);
    const hasParams = Object.keys(params).length > 0;
    if (path === safeDecode(pathname)) {
      // Já está na tela: não empilha uma cópia dela. O post reage à troca de `comment`
      // (rola e destaca); as outras telas só leem os parâmetros ao abrir.
      if (!hasParams) return;
      if (path.startsWith('/post/')) {
        router.setParams(params);
        return;
      }
    }
    router.push(url as never);
  }, [response, pathname]);
}

/** Componente à parte para o `usePathname` não re-renderizar o layout inteiro a cada tela. */
export function NotificationNavigator() {
  useNotificationNavigation();
  return null;
}

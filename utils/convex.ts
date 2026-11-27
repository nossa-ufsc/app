import { ConvexHttpClient } from 'convex/browser';
import { ConvexReactClient } from 'convex/react';

const configuredUrl = process.env.EXPO_PUBLIC_CONVEX_URL?.trim();

/**
 * Indica se o app tem uma URL real do Convex configurada.
 * Em desenvolvimento sem `.env`, usamos um placeholder para o app iniciar sem crash
 * (mantendo o fallback local documentado no README).
 */
export const isConvexConfigured = Boolean(configuredUrl);

const convexUrl = configuredUrl || 'https://dev-placeholder.convex.cloud';

export const convex = new ConvexReactClient(convexUrl, {
  unsavedChangesWarning: false,
});

/**
 * Cliente HTTP sem WebSocket para ações de autenticação (`refreshSession`, login,
 * logout). O `AuthenticationManager` do `ConvexReactClient` pausa/para o WebSocket
 * antes de chamar `fetchAccessToken`; chamar `convex.action` ali trava em deadlock.
 */
export const convexHttp = new ConvexHttpClient(convexUrl);

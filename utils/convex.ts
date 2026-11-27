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

/**
 * Em rede ruim o handshake do WebSocket pode ficar pendurado em "connecting". O Convex só
 * desiste depois de 60s sem ouvir o servidor, e nesse meio tempo nenhuma query ou mutation
 * anda (e um `stopSocket` da renovação de login espera esse socket abrir para sempre).
 * Aqui o socket que não abriu a tempo é dado como fechado e o Convex tenta de novo. O prazo
 * cresce a cada estouro seguido, para uma rede só lenta (TLS demorado) conseguir conectar.
 */
const WS_CONNECT_TIMEOUTS_MS = [10_000, 15_000, 20_000, 30_000];
let consecutiveConnectTimeouts = 0;
let lastSocketActivityAt = 0;
let connectStartedAt = 0;

// Só define a classe onde existe `WebSocket` (o render estático da web roda sem ele).
const TimedWebSocket =
  typeof WebSocket === 'undefined'
    ? undefined
    : class TimedWebSocket extends WebSocket {
        constructor(url: string | URL, protocols?: string | string[]) {
          super(url, protocols);
          let settled = false;
          let timedOut = false;
          connectStartedAt = Date.now();
          const timeoutMs =
            WS_CONNECT_TIMEOUTS_MS[
              Math.min(consecutiveConnectTimeouts, WS_CONNECT_TIMEOUTS_MS.length - 1)
            ];
          const timer = setTimeout(() => {
            if (settled || this.readyState !== WebSocket.CONNECTING) return;
            settled = true;
            timedOut = true;
            connectStartedAt = 0;
            consecutiveConnectTimeouts += 1;
            // Pega o handler atual (o Convex troca o `onclose` quando fecha um socket em
            // "connecting") e solta os outros, para um evento atrasado do nativo não mexer no
            // estado do Convex, que a essa altura já pode estar com outro socket.
            const onclose = this.onclose;
            this.onopen = null;
            this.onmessage = null;
            this.onerror = null;
            this.onclose = null;
            try {
              this.close();
            } catch {
              // socket já morreu do lado nativo
            }
            onclose?.call(this, { code: 1006, reason: '', wasClean: false } as CloseEvent);
          }, timeoutMs);
          this.addEventListener('open', () => {
            if (timedOut) {
              // No Android o `close()` antes de abrir não faz nada (o nativo só registra o
              // socket no `onOpen`): fecha agora para não sobrar conexão órfã.
              try {
                this.close();
              } catch {
                // já fechado
              }
              return;
            }
            settled = true;
            connectStartedAt = 0;
            clearTimeout(timer);
            consecutiveConnectTimeouts = 0;
            lastSocketActivityAt = Date.now();
          });
          this.addEventListener('message', () => {
            lastSocketActivityAt = Date.now();
          });
          this.addEventListener('close', () => {
            settled = true;
            connectStartedAt = 0;
            clearTimeout(timer);
          });
        }
      };

export const convex = new ConvexReactClient(convexUrl, {
  unsavedChangesWarning: false,
  webSocketConstructor: TimedWebSocket,
  // Sem isso, logo depois do servidor aceitar o JWT salvo o Convex força uma renovação por
  // HTTP (gira o refresh token) em toda abertura do app. Com o JWT ainda válido, ele só
  // agenda a renovação para perto do vencimento.
  initialAuthTokenReuse: true,
  // Renova 2 min antes de vencer (o padrão é 10s): numa rede lenta a renovação ainda
  // termina com o JWT atual valendo.
  authRefreshTokenLeewaySeconds: 120,
});

interface InternalWebSocketManager {
  socket?: { state?: string; paused?: string };
  retries?: number;
  tryReconnectImmediately?: () => void;
  closeAndReconnect?: (reason: string) => void;
}

function getWebSocketManager(): InternalWebSocketManager | undefined {
  const internal = convex as unknown as {
    cachedSync?: { webSocketManager?: InternalWebSocketManager };
  };
  return internal.cachedSync?.webSocketManager;
}

/**
 * Acorda o WebSocket do Convex no React Native (onde `window.addEventListener('online')`
 * não existe). Cancela esperas longas de backoff (até 24s) e, opcionalmente, recicla um
 * socket silencioso demais (TCP half-open depois de segundo plano ou onboarding longo).
 */
export function wakeConvexWebSocket({
  reason,
  forceIfIdleMs,
  forceIfConnectingMs,
}: {
  reason: string;
  forceIfIdleMs?: number;
  forceIfConnectingMs?: number;
}) {
  if (!isConvexConfigured) return;
  consecutiveConnectTimeouts = 0;
  const wsManager = getWebSocketManager();
  if (!wsManager) return;

  const state = wsManager.socket?.state;
  if (state === 'disconnected') {
    if (typeof wsManager.retries === 'number') wsManager.retries = 0;
    wsManager.tryReconnectImmediately?.();
    return;
  }

  if (
    forceIfConnectingMs !== undefined &&
    state === 'connecting' &&
    connectStartedAt > 0 &&
    Date.now() - connectStartedAt >= forceIfConnectingMs
  ) {
    if (typeof wsManager.retries === 'number') wsManager.retries = 0;
    wsManager.closeAndReconnect?.(reason);
    return;
  }

  if (
    forceIfIdleMs !== undefined &&
    state === 'ready' &&
    wsManager.socket?.paused === 'no' &&
    lastSocketActivityAt > 0 &&
    Date.now() - lastSocketActivityAt >= forceIfIdleMs
  ) {
    if (typeof wsManager.retries === 'number') wsManager.retries = 0;
    wsManager.closeAndReconnect?.(reason);
  }
}

/**
 * Cliente HTTP sem WebSocket para ações de autenticação (`refreshSession`, login,
 * logout). O `AuthenticationManager` do `ConvexReactClient` pausa/para o WebSocket
 * antes de chamar `fetchAccessToken`; chamar `convex.action` ali trava em deadlock.
 */
export const convexHttp = new ConvexHttpClient(convexUrl);

/** Prazo da renovação do JWT; ao estourar, a requisição é cancelada de verdade. */
export const REFRESH_REQUEST_TIMEOUT_MS = 15_000;

const fetchWithAbortTimeout: typeof fetch = (input, init) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REFRESH_REQUEST_TIMEOUT_MS);
  return fetch(input, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer));
};

/**
 * Cliente HTTP só para `refreshSession`. A requisição precisa ser abortada (não só ignorada):
 * se uma renovação esquecida chegasse ao servidor depois de outra mais nova, o caminho de
 * carência do token anterior giraria a sessão de novo e invalidaria o token que o app salvou.
 */
export const convexRefreshHttp = new ConvexHttpClient(convexUrl, { fetch: fetchWithAbortTimeout });

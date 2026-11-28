import { useCallback, useEffect, useMemo } from 'react';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { ConvexError } from 'convex/values';
import { create } from 'zustand';
import {
  REFRESH_REQUEST_TIMEOUT_MS,
  convex,
  convexHttp,
  convexRefreshHttp,
  isConvexConfigured,
  wakeConvexWebSocket,
} from './convex';
import { useEnvironmentStore } from './use-environment-store';
import { withTimeout } from './with-timeout';
import { clearCachedQueries } from './use-cached-query';
import { api } from '@/convex/_generated/api';
import { getInstallationId } from '@/features/notifications/installation-id';

const CONVEX_SESSION_KEY = 'nossa_ufsc_convex_session_v1';
const EXPIRY_SKEW_MS = 60_000;

export interface ConvexAuthSession {
  jwt: string;
  refreshToken: string;
  expiresAt: number;
}

interface ConvexAuthState {
  session: ConvexAuthSession | null;
  hydrated: boolean;
  /** Recria o `fetchAccessToken`: o provider só chama `setAuth` de novo se ele mudar. */
  retryNonce: number;
  setSession: (session: ConvexAuthSession | null) => void;
  setHydrated: (hydrated: boolean) => void;
  bumpRetry: () => void;
}

// Fica no `globalThis` para o Fast Refresh não recriar o store ao editar este arquivo:
// um store novo nasce com `hydrated: false` e o app inteiro trava no "carregando login".
const authGlobal = globalThis as typeof globalThis & {
  __nossaConvexAuthStore?: ReturnType<typeof createAuthStore>;
  __nossaConvexAuthHydrate?: Promise<void> | null;
};

function createAuthStore() {
  return create<ConvexAuthState>((set) => ({
    session: null,
    hydrated: false,
    retryNonce: 0,
    setSession: (session) => set({ session }),
    setHydrated: (hydrated) => set({ hydrated }),
    bumpRetry: () => set((state) => ({ retryNonce: state.retryNonce + 1 })),
  }));
}

if (!authGlobal.__nossaConvexAuthStore) authGlobal.__nossaConvexAuthStore = createAuthStore();
export const useConvexAuthStore = authGlobal.__nossaConvexAuthStore;

let refreshInFlight: Promise<ConvexAuthSession | null> | null = null;

// Renovação falhou por rede/servidor: sem nova tentativa o Convex fica deslogado.
const RETRY_BASE_MS = 2_000;
const RETRY_MAX_MS = 60_000;
let retryAttempt = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let refreshFailed = false;
let lastFailureAt = 0;
/** Gatilhos (app ativo, WebSocket de volta) não furam a espera mínima: evita laço. */
const TRIGGER_MIN_GAP_MS = 5_000;

function retryAuthNow() {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  const session = useConvexAuthStore.getState().session;
  if (!refreshFailed || !session) return;
  // JWT ainda vale: o Convex seguiu autenticado com ele (ver `fetchAccessToken`). Trocar o
  // `fetchAccessToken` agora faria o provider chamar `clearAuth` e derrubar essa sessão, então
  // renova por fora e só reinicia o `setAuth` quando já houver token novo para entregar.
  if (Date.now() + EXPIRY_SKEW_MS < session.expiresAt) {
    refreshSessionDeduped(session.refreshToken).then((next) => {
      if (next) useConvexAuthStore.getState().bumpRetry();
    });
    return;
  }
  useConvexAuthStore.getState().bumpRetry();
}

function retryAuthOnTrigger() {
  if (!refreshFailed || Date.now() - lastFailureAt < TRIGGER_MIN_GAP_MS) return;
  retryAuthNow();
}

function scheduleAuthRetry() {
  refreshFailed = true;
  lastFailureAt = Date.now();
  if (retryTimer) clearTimeout(retryTimer);
  const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** retryAttempt);
  retryAttempt += 1;
  retryTimer = setTimeout(retryAuthNow, delay);
}

function resetAuthRetry() {
  refreshFailed = false;
  retryAttempt = 0;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
}

const isSessionExpiredError = (error: unknown) =>
  error instanceof ConvexError &&
  (error.data as { code?: unknown } | undefined)?.code === 'SESSION_EXPIRED';

/** Keychain às vezes não responde (simulador, aparelho bloqueado): nunca segura o boot. */
const KEYCHAIN_TIMEOUT_MS = 3_000;
const DEV_RECOVERY_TIMEOUT_MS = 8_000;
const LOGOUT_REMOTE_TIMEOUT_MS = 5_000;
/** Quanto o Convex espera a renovação (o pedido em si é abortado antes, em `convexRefreshHttp`). */
const REFRESH_WAIT_MS = REFRESH_REQUEST_TIMEOUT_MS + 5_000;

// Conta de dev/revisão (`loginDemoReviewer`) e o mock offline do login de visitante.
const DEV_ENROLLMENTS = new Set(['demo-reviewer', '20240001']);

async function persistSession(session: ConvexAuthSession | null) {
  try {
    const op = session
      ? SecureStore.setItemAsync(CONVEX_SESSION_KEY, JSON.stringify(session))
      : SecureStore.deleteItemAsync(CONVEX_SESSION_KEY);
    await withTimeout(op, KEYCHAIN_TIMEOUT_MS, 'SecureStore write');
  } catch (error) {
    console.error('Error persisting Convex session:', error);
  }
}

export async function setConvexSession(session: ConvexAuthSession | null) {
  resetAuthRetry();
  if (session) {
    // Acorda um WebSocket que ficou em backoff, travado em `connecting` ou half-open
    // durante o onboarding/login antes de o provider enviar o `Authenticate`.
    wakeConvexWebSocket({
      reason: 'AuthLogin',
      forceIfIdleMs: 15_000,
      forceIfConnectingMs: 2_500,
    });
  }
  useConvexAuthStore.getState().setSession(session);
  await persistSession(session);
}

export async function clearConvexSession() {
  const current = useConvexAuthStore.getState().session;

  // Tira o aparelho do push enquanto o JWT ainda vale. O servidor também apaga o aparelho ao
  // revogar a sessão, mas aparelhos registrados com JWT antigo (sem `sid`) dependem disto.
  if (current && isConvexConfigured) {
    try {
      // Pelo WebSocket: se ele estiver pausado (renovando o JWT, sem rede) a chamada espera
      // para sempre e o botão "Sair" parece não fazer nada.
      await withTimeout(
        convex.mutation(api.push.unregisterDevice, { installationId: getInstallationId() }),
        LOGOUT_REMOTE_TIMEOUT_MS,
        'Push unregister'
      );
    } catch (error) {
      console.warn('Failed to unregister push device on logout:', error);
    }
  }

  useConvexAuthStore.getState().setSession(null);
  await persistSession(null);
  clearCachedQueries();

  if (current?.refreshToken && isConvexConfigured) {
    try {
      await withTimeout(
        convexHttp.action(api.authActions.logout, { refreshToken: current.refreshToken }),
        LOGOUT_REMOTE_TIMEOUT_MS,
        'Session revoke'
      );
    } catch (error) {
      console.warn('Failed to revoke Convex session on logout:', error);
    }
  }
}

/**
 * Em dev, a conta demo pode ficar sem sessão Convex (keychain limpo, login de visitante
 * que caiu no mock offline, deployment trocado). Em vez de deixar Comunidade/perfil
 * presos no loader, refaz o login rápido de dev com o mesmo `loginDemoReviewer`.
 */
async function recoverDevSession(): Promise<void> {
  if (!__DEV__ || !isConvexConfigured) return;
  const env = useEnvironmentStore.getState();
  const enrollment = env.user?.enrollmentNumber ?? env.user?.id;
  if (!env.isAuthenticated || !enrollment || !DEV_ENROLLMENTS.has(enrollment)) return;

  try {
    const result = await withTimeout(
      convexHttp.action(api.authActions.loginDemoReviewer, {
        reviewCode: 'dev',
      }),
      DEV_RECOVERY_TIMEOUT_MS,
      'Dev session recovery'
    );
    await setConvexSession({
      jwt: result.jwt,
      refreshToken: result.refreshToken,
      expiresAt: result.expiresAt,
    });
    const user = useEnvironmentStore.getState().user;
    if (user) {
      useEnvironmentStore.getState().setUser({
        ...user,
        id: result.user.id,
        enrollmentNumber: result.user.enrollmentNumber,
        convexUserId: result.user.convexUserId,
        displayName: user.displayName ?? result.user.displayName,
      });
    }
    console.log('[convex-auth] sessão de dev recuperada');
  } catch (error) {
    console.warn('[convex-auth] não deu para recuperar a sessão de dev:', error);
  }
}

function hydrateSessionOnce(): Promise<void> {
  // Já hidratado (ex.: Fast Refresh reexecutou o módulo): nada a fazer.
  if (useConvexAuthStore.getState().hydrated) return Promise.resolve();
  if (authGlobal.__nossaConvexAuthHydrate) return authGlobal.__nossaConvexAuthHydrate;
  authGlobal.__nossaConvexAuthHydrate = (async () => {
    try {
      // No iOS o Keychain (SecureStore) sobrevive a desinstalações enquanto o MMKV
      // é apagado. Se o app não está autenticado localmente, descartamos qualquer
      // sessão órfã do Keychain para não restaurar conta antiga durante o onboarding.
      if (!useEnvironmentStore.getState().isAuthenticated) {
        if (!useConvexAuthStore.getState().session) {
          await withTimeout(
            SecureStore.deleteItemAsync(CONVEX_SESSION_KEY),
            KEYCHAIN_TIMEOUT_MS,
            'SecureStore delete'
          ).catch(() => {});
        }
        return;
      }

      const raw = await withTimeout(
        SecureStore.getItemAsync(CONVEX_SESSION_KEY),
        KEYCHAIN_TIMEOUT_MS,
        'SecureStore read'
      ).catch((error) => {
        console.warn('[convex-auth] keychain não respondeu:', error);
        return null;
      });
      if (raw && !useConvexAuthStore.getState().session) {
        const parsed = JSON.parse(raw) as ConvexAuthSession;
        if (parsed?.jwt && parsed?.refreshToken && typeof parsed?.expiresAt === 'number') {
          useConvexAuthStore.getState().setSession(parsed);
        }
      }

      if (!useConvexAuthStore.getState().session) {
        await recoverDevSession();
      }
    } catch (error) {
      console.error('Error hydrating Convex session:', error);
    } finally {
      useConvexAuthStore.getState().setHydrated(true);
      authGlobal.__nossaConvexAuthHydrate = null;
    }
  })();
  return authGlobal.__nossaConvexAuthHydrate;
}

async function refreshSessionDeduped(refreshToken: string): Promise<ConvexAuthSession | null> {
  if (!isConvexConfigured) return null;
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      // HTTP puro, nunca `convex.action` (WebSocket): o Convex pausa/para o WebSocket
      // enquanto `fetchAccessToken` roda, o que causaria deadlock. O cliente aborta o pedido
      // depois de `REFRESH_REQUEST_TIMEOUT_MS`, e `refreshInFlight` só libera quando ele
      // termina de fato: nunca há dois pedidos com o mesmo refresh token ao mesmo tempo.
      const next = await convexRefreshHttp.action(api.authActions.refreshSession, {
        refreshToken,
      });
      const nextSession: ConvexAuthSession = {
        jwt: next.jwt,
        refreshToken: next.refreshToken,
        expiresAt: next.expiresAt,
      };
      await setConvexSession(nextSession);
      return nextSession;
    } catch (error) {
      console.warn('Convex session refresh failed:', error);
      // Só descarta a sessão quando o servidor diz que ela acabou. Erro de rede ou
      // rate limit não pode jogar fora o refresh token (a pessoa ficaria deslogada
      // da comunidade até entrar de novo pelo idUFSC).
      if (isSessionExpiredError(error)) {
        await setConvexSession(null);
        if (__DEV__) await recoverDevSession();
        return useConvexAuthStore.getState().session;
      }
      scheduleAuthRetry();
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

/**
 * Hook passado ao `ConvexProviderWithAuth` para injetar e renovar automaticamente
 * o JWT RS256 emitido pelo `convex/authActions.ts`.
 */
export function useConvexCustomAuth() {
  const session = useConvexAuthStore((state) => state.session);
  const hydrated = useConvexAuthStore((state) => state.hydrated);
  const retryNonce = useConvexAuthStore((state) => state.retryNonce);

  useEffect(() => {
    hydrateSessionOnce();
  }, []);

  // WebSocket reconectado = rede de volta: tenta sem esperar o próximo passo da espera.
  // Também acorda o WebSocket ao voltar do segundo plano (o Convex escuta `window.online`,
  // que não existe no React Native, e pode ficar preso em backoff de até 24s ou TCP morto).
  useEffect(() => {
    let backgroundedAt: number | null = null;
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        backgroundedAt = Date.now();
        return;
      }
      if (state === 'active') {
        const awayMs = backgroundedAt ? Date.now() - backgroundedAt : 0;
        backgroundedAt = null;
        wakeConvexWebSocket({
          reason: 'AppForeground',
          forceIfIdleMs: awayMs >= 10_000 ? 15_000 : undefined,
          forceIfConnectingMs: 2_500,
        });
        retryAuthOnTrigger();
      }
    });
    let wasConnected = convex.connectionState().isWebSocketConnected;
    const unsubscribe = convex.subscribeToConnectionState((state) => {
      if (state.isWebSocketConnected && !wasConnected) retryAuthOnTrigger();
      wasConnected = state.isWebSocketConnected;
    });
    return () => {
      appState.remove();
      unsubscribe();
    };
  }, []);

  const fetchAccessToken = useCallback(
    async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
      const current = useConvexAuthStore.getState().session;
      if (!current) return null;

      const isExpiredOrSoon = Date.now() + EXPIRY_SKEW_MS >= current.expiresAt;
      if (!forceRefreshToken && !isExpiredOrSoon) {
        // Senão cada volta ao app refaria o `setAuth` à toa, piscando a autenticação.
        resetAuthRetry();
        return current.jwt;
      }

      // Rede travada não segura o WebSocket: o Convex pode estar com ele parado esperando isto.
      const refreshed = await withTimeout(
        refreshSessionDeduped(current.refreshToken),
        REFRESH_WAIT_MS,
        'Session refresh'
      ).catch(() => null);
      if (refreshed) {
        resetAuthRetry();
        return refreshed.jwt;
      }
      // Renovação falhou por rede, mas o JWT atual ainda vale: segue com ele em vez de
      // derrubar a autenticação (o Convex trataria `null` como deslogado). A nova tentativa
      // já ficou agendada em `scheduleAuthRetry`.
      const latest = useConvexAuthStore.getState().session;
      return latest && Date.now() < latest.expiresAt ? latest.jwt : null;
    },
    // `retryNonce` só existe para trocar a identidade da função (ver o store).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [retryNonce]
  );

  return useMemo(
    () => ({
      isLoading: !hydrated,
      isAuthenticated: Boolean(session?.jwt),
      fetchAccessToken,
    }),
    [hydrated, session?.jwt, fetchAccessToken]
  );
}

/** Logado no app, mas sem sessão da comunidade (refresh vencido/revogado, keychain perdido). */
export function useCommunitySessionMissing() {
  const hydrated = useConvexAuthStore((state) => state.hydrated);
  const hasSession = useConvexAuthStore((state) => Boolean(state.session));
  const appAuthenticated = useEnvironmentStore((state) => state.isAuthenticated);
  return isConvexConfigured && hydrated && appAuthenticated && !hasSession;
}

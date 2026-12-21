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
import { useEnvironmentStore, whenEnvironmentStorageOpen } from './use-environment-store';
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
  /**
   * A leitura do Keychain falhou (aparelho bloqueado, Keychain lento): ainda não dá para
   * dizer que não há sessão, então o login segue "carregando" até uma leitura responder.
   */
  readFailed: boolean;
  /** Recria o `fetchAccessToken`: o provider só chama `setAuth` de novo se ele mudar. */
  retryNonce: number;
  setSession: (session: ConvexAuthSession | null) => void;
  setHydrated: (hydrated: boolean) => void;
  setReadFailed: (readFailed: boolean) => void;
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
    readFailed: false,
    retryNonce: 0,
    setSession: (session) => set({ session }),
    setHydrated: (hydrated) => set({ hydrated }),
    setReadFailed: (readFailed) => set({ readFailed }),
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

/**
 * O app acorda em segundo plano com o aparelho bloqueado (sync do Moodle, push). Com a
 * proteção padrão (`WHEN_UNLOCKED`) o Keychain recusa ler e gravar nessa hora, e a sessão
 * parecia ter sumido. Itens antigos seguem legíveis e mudam de proteção na próxima gravação.
 */
const SESSION_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

/** Muda a cada login/logout: uma leitura do Keychain que termina depois é descartada. */
let sessionEpoch = 0;

/** A última gravação falhou: o Keychain está atrás da memória até `flushPendingPersist`. */
let persistPending = false;

async function persistSession(session: ConvexAuthSession | null) {
  try {
    const op = session
      ? SecureStore.setItemAsync(CONVEX_SESSION_KEY, JSON.stringify(session), SESSION_STORE_OPTIONS)
      : SecureStore.deleteItemAsync(CONVEX_SESSION_KEY, SESSION_STORE_OPTIONS);
    await withTimeout(op, KEYCHAIN_TIMEOUT_MS, 'SecureStore write');
    persistPending = false;
  } catch (error) {
    persistPending = true;
    console.error('Error persisting Convex session:', error);
  }
}

/** Regrava a sessão em memória quando o app volta: o refresh token já girou no servidor. */
function flushPendingPersist() {
  // Com a leitura ainda pendente, `null` em memória não quer dizer "sem sessão".
  if (!persistPending || useConvexAuthStore.getState().readFailed) return;
  persistSession(useConvexAuthStore.getState().session).catch(() => {});
}

/**
 * Carrega a sessão guardada no Keychain. Devolve `false` quando a leitura falhou, o que é
 * diferente de não haver sessão: o item pode estar lá e só não dar para ler agora.
 */
async function loadStoredSession(): Promise<boolean> {
  const epoch = sessionEpoch;
  let raw: string | null;
  try {
    raw = await withTimeout(
      SecureStore.getItemAsync(CONVEX_SESSION_KEY, SESSION_STORE_OPTIONS),
      KEYCHAIN_TIMEOUT_MS,
      'SecureStore read'
    );
  } catch (error) {
    console.warn('[convex-auth] keychain não respondeu:', error);
    return false;
  }
  // Entrou ou saiu da conta durante a leitura: o valor lido já não vale (não ressuscita logout).
  if (epoch !== sessionEpoch) return true;
  if (raw && !useConvexAuthStore.getState().session) {
    try {
      const parsed = JSON.parse(raw) as ConvexAuthSession;
      if (parsed?.jwt && parsed?.refreshToken && typeof parsed?.expiresAt === 'number') {
        useConvexAuthStore.getState().setSession(parsed);
        // Regrava já: itens antigos (`WHEN_UNLOCKED`) passam para a proteção nova sem
        // esperar a próxima renovação.
        persistSession(parsed).catch(() => {});
      }
    } catch (error) {
      console.error('Error parsing stored Convex session:', error);
    }
  }
  return true;
}

/**
 * Tentativas com o app aberto antes de desistir e mostrar o "reconectar" (Keychain quebrado
 * de vez). Em segundo plano não conta nem agenda: o aparelho pode estar bloqueado, e a
 * volta ao primeiro plano tenta de novo.
 */
const READ_RETRY_MAX_ATTEMPTS = 5;
let readRetryAttempt = 0;
let readRetryTimer: ReturnType<typeof setTimeout> | null = null;
let readRetryInFlight = false;

function stopStoredSessionRetry() {
  sessionEpoch += 1;
  if (readRetryTimer) clearTimeout(readRetryTimer);
  readRetryTimer = null;
  readRetryAttempt = 0;
  useConvexAuthStore.getState().setReadFailed(false);
}

function scheduleStoredSessionRetry() {
  if (readRetryTimer) clearTimeout(readRetryTimer);
  readRetryTimer = null;
  if (AppState.currentState !== 'active') return;
  if (readRetryAttempt >= READ_RETRY_MAX_ATTEMPTS) {
    stopStoredSessionRetry();
    return;
  }
  const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** readRetryAttempt);
  readRetryAttempt += 1;
  readRetryTimer = setTimeout(retryStoredSessionRead, delay);
}

async function retryStoredSessionRead() {
  if (!useConvexAuthStore.getState().readFailed || readRetryInFlight) return;
  if (readRetryTimer) clearTimeout(readRetryTimer);
  readRetryTimer = null;
  if (useConvexAuthStore.getState().session || !useEnvironmentStore.getState().isAuthenticated) {
    stopStoredSessionRetry();
    return;
  }
  readRetryInFlight = true;
  try {
    const loaded = await loadStoredSession();
    // Entrou ou saiu da conta durante a leitura: quem fez isso já limpou o estado.
    if (!useConvexAuthStore.getState().readFailed) return;
    if (!loaded) {
      scheduleStoredSessionRetry();
      return;
    }
    stopStoredSessionRetry();
    if (!useConvexAuthStore.getState().session) await recoverDevSession();
  } finally {
    readRetryInFlight = false;
  }
}

/** App de volta ao primeiro plano: aparelho desbloqueado, o Keychain volta a responder. */
function retryStoredSessionOnForeground() {
  if (!useConvexAuthStore.getState().readFailed) return;
  readRetryAttempt = 0;
  retryStoredSessionRead().catch(() => {});
}

export async function setConvexSession(session: ConvexAuthSession | null) {
  resetAuthRetry();
  stopStoredSessionRetry();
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

  stopStoredSessionRetry();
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
      // Sem o store do aparelho aberto, "não autenticado" ainda não quer dizer nada:
      // apagar a sessão agora deslogaria uma conta que está lá.
      await whenEnvironmentStorageOpen();

      // No iOS o Keychain (SecureStore) sobrevive a desinstalações enquanto o MMKV
      // é apagado. Se o app não está autenticado localmente, descartamos qualquer
      // sessão órfã do Keychain para não restaurar conta antiga durante o onboarding.
      if (!useEnvironmentStore.getState().isAuthenticated) {
        if (!useConvexAuthStore.getState().session) {
          await withTimeout(
            SecureStore.deleteItemAsync(CONVEX_SESSION_KEY, SESSION_STORE_OPTIONS),
            KEYCHAIN_TIMEOUT_MS,
            'SecureStore delete'
          ).catch(() => {});
        }
        return;
      }

      const loaded = await loadStoredSession();
      if (!loaded && !useConvexAuthStore.getState().session) {
        // Não libera o "reconectar": tenta de novo sozinho e quando o app voltar.
        useConvexAuthStore.getState().setReadFailed(true);
        scheduleStoredSessionRetry();
        return;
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
  const readFailed = useConvexAuthStore((state) => state.readFailed);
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
        retryStoredSessionOnForeground();
        flushPendingPersist();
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
      isLoading: !hydrated || readFailed,
      isAuthenticated: Boolean(session?.jwt),
      fetchAccessToken,
    }),
    [hydrated, readFailed, session?.jwt, fetchAccessToken]
  );
}

/** Logado no app, mas sem sessão da comunidade (refresh vencido/revogado, keychain perdido). */
export function useCommunitySessionMissing() {
  const hydrated = useConvexAuthStore((state) => state.hydrated);
  const readFailed = useConvexAuthStore((state) => state.readFailed);
  const hasSession = useConvexAuthStore((state) => Boolean(state.session));
  const appAuthenticated = useEnvironmentStore((state) => state.isAuthenticated);
  return isConvexConfigured && hydrated && !readFailed && appAuthenticated && !hasSession;
}

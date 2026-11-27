import { useCallback, useEffect, useMemo } from 'react';
import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import { convex, convexHttp, isConvexConfigured } from './convex';
import { useEnvironmentStore } from './use-environment-store';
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
  setSession: (session: ConvexAuthSession | null) => void;
  setHydrated: (hydrated: boolean) => void;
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
    setSession: (session) => set({ session }),
    setHydrated: (hydrated) => set({ hydrated }),
  }));
}

if (!authGlobal.__nossaConvexAuthStore) authGlobal.__nossaConvexAuthStore = createAuthStore();
export const useConvexAuthStore = authGlobal.__nossaConvexAuthStore;

let refreshInFlight: Promise<ConvexAuthSession | null> | null = null;

/** Keychain às vezes não responde (simulador, aparelho bloqueado): nunca segura o boot. */
const KEYCHAIN_TIMEOUT_MS = 3_000;
const DEV_RECOVERY_TIMEOUT_MS = 8_000;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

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
  useConvexAuthStore.getState().setSession(session);
  await persistSession(session);
}

export async function clearConvexSession() {
  const current = useConvexAuthStore.getState().session;

  // Tira o aparelho do push enquanto o JWT ainda vale. O servidor também apaga o aparelho ao
  // revogar a sessão, mas aparelhos registrados com JWT antigo (sem `sid`) dependem disto.
  if (current && isConvexConfigured) {
    try {
      await convex.mutation(api.push.unregisterDevice, { installationId: getInstallationId() });
    } catch (error) {
      console.warn('Failed to unregister push device on logout:', error);
    }
  }

  useConvexAuthStore.getState().setSession(null);
  await persistSession(null);

  if (current?.refreshToken && isConvexConfigured) {
    try {
      await convexHttp.action(api.authActions.logout, {
        refreshToken: current.refreshToken,
      });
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
        campus: env.campus ?? undefined,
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
      // Usa `convexHttp` (HTTP puro), nunca `convex.action` (WebSocket): o Convex
      // pausa/para o WebSocket enquanto `fetchAccessToken` roda, o que causaria deadlock.
      const next = await convexHttp.action(api.authActions.refreshSession, { refreshToken });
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
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('SESSION_EXPIRED')) {
        await setConvexSession(null);
        if (__DEV__) await recoverDevSession();
        return useConvexAuthStore.getState().session;
      }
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

  useEffect(() => {
    hydrateSessionOnce();
  }, []);

  const fetchAccessToken = useCallback(
    async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
      const current = useConvexAuthStore.getState().session;
      if (!current) return null;

      const isExpiredOrSoon = Date.now() + EXPIRY_SKEW_MS >= current.expiresAt;
      if (!forceRefreshToken && !isExpiredOrSoon) {
        return current.jwt;
      }

      const refreshed = await refreshSessionDeduped(current.refreshToken);
      return refreshed?.jwt ?? null;
    },
    []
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

import * as AuthSession from 'expo-auth-session';
import { useEffect, useState } from 'react';
import * as WebBrowser from 'expo-web-browser';
import * as SecureStore from 'expo-secure-store';
import { Campus, Subject, User } from '@/types';
import { useEnvironmentStore } from '../../../utils/use-environment-store';
import { generateSemesterCalendarFromPlan } from '../../../features/calendar/utils/generate-semester-calendar';
import { getSemesterPlan } from '../../../features/calendar/hooks/use-semester-plan';
import { rebuildSchedule as rebuildLocalSchedule } from '../../../utils/use-rebuild-schedule';
import { useCalendar } from '../../../features/calendar/hooks/use-calendar';
import { cancelAllLocalReminders } from '@/utils/local-reminders';
import { convex, convexHttp, isConvexConfigured } from '@/utils/convex';
import { clearConvexSession, setConvexSession } from '@/utils/convex-auth';
import { withTimeout } from '@/utils/with-timeout';
import { api } from '@/convex/_generated/api';
import { mockFetchSubjects, mockFetchUserInformation } from '../mocks/cagr-api';
import { usePostHog } from 'posthog-react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Alert, Platform } from 'react-native';
import { useActionSheet } from '@/ui/action-sheet';
import { useMoodleStore } from '@/features/moodle/hooks/use-moodle-store';
import { unregisterMoodleBackgroundSync } from '@/features/moodle/tasks/background-sync';
import type { UnifiedAuthResult } from '@/features/moodle/components/unified-auth-modal';

// Temporarily disabled so the real CAGR OAuth flow runs in dev builds (instead of
// the mock login). Set back to `__DEV__` to restore the dev mock. Guest mode still
// uses the mocks regardless.
const isDev = false;

const LOGOUT_STEP_TIMEOUT_MS = 4_000;
/** Push e revogação da sessão têm 5 s cada dentro de `clearConvexSession`. */
const LOGOUT_CONVEX_TIMEOUT_MS = 12_000;

const CLIENT_ID = process.env.EXPO_PUBLIC_CAGR_CLIENT_ID;

const REDIRECT_URI = AuthSession.makeRedirectUri({
  scheme: CLIENT_ID,
  path: process.env.EXPO_PUBLIC_CAGR_REDIRECT_URI,
});

const UFSC_CAS = 'https://sistemas.ufsc.br';

const ACCESS_TOKEN_KEY = 'nossa_ufsc_access_token';

/**
 * Login em andamento (`state` aleatório + verifier PKCE do pedido). No Android o CAS
 * volta por deep link (`+native-intent`), fora do `promptAsync`; o código só é aceito
 * se o `state` bater com um login que o próprio app abriu há pouco. Sem isso, um link
 * `nossa-ufsc://onboarding?code=...` de terceiros logaria o aparelho na conta de outra
 * pessoa.
 */
const PENDING_LOGIN_KEY = 'nossa_ufsc_pending_oauth';
const PENDING_LOGIN_MAX_AGE_MS = 10 * 60 * 1000;

type PendingLogin = {
  state: string;
  codeVerifier?: string;
  createdAt: number;
  /** `community`: só recria a sessão da comunidade, sem tocar na grade. */
  purpose?: 'login' | 'reload' | 'community';
  minSemester?: number;
};

const savePendingLogin = async (
  request: AuthSession.AuthRequest | null,
  extra: Pick<PendingLogin, 'purpose' | 'minSemester'> = {}
) => {
  if (!request?.state) return;
  const pending: PendingLogin = {
    state: request.state,
    codeVerifier: request.codeVerifier,
    createdAt: Date.now(),
    ...extra,
  };
  await SecureStore.setItemAsync(PENDING_LOGIN_KEY, JSON.stringify(pending)).catch(() => {});
};

/** Lê e apaga o login pendente; `null` se não houver um válido para esse `state`. */
const takePendingLogin = async (state: string | undefined): Promise<PendingLogin | null> => {
  const raw = await SecureStore.getItemAsync(PENDING_LOGIN_KEY).catch(() => null);
  await SecureStore.deleteItemAsync(PENDING_LOGIN_KEY).catch(() => {});
  if (!raw || !state) return null;
  try {
    const pending = JSON.parse(raw) as PendingLogin;
    const fresh = Date.now() - pending.createdAt < PENDING_LOGIN_MAX_AGE_MS;
    return fresh && pending.state === state ? pending : null;
  } catch {
    return null;
  }
};

/**
 * No Android o retorno do CAS chega por deep link e o `promptAsync` pode resolver como
 * `dismiss`: o `handleForcedAuthentication` entrega o código aqui.
 */
let reauthWaiter: {
  state: string;
  resolve: (value: { code: string; codeVerifier?: string }) => void;
} | null = null;

/** Curto: fechar a aba do CAS sem logar também cai na espera e deixaria o spinner girando. */
const DEEP_LINK_WAIT_MS = 4 * 1000;

const semesterReached = (semester: number | null, minSemester?: number) =>
  minSemester === undefined || (semester !== null && semester >= minSemester);

const discovery = {
  authorizationEndpoint: `${UFSC_CAS}/oauth2.0/authorize`,
  tokenEndpoint: `${UFSC_CAS}/oauth2.0/accessToken`,
};

WebBrowser.maybeCompleteAuthSession();

export interface UseCAGRLoginResult {
  isAuthenticated: boolean;
  isLoading: boolean;
  handleLogin: (options: { onSuccess: () => void; isGuest?: boolean }) => Promise<void>;
  handleReviewerLogin: (reviewCode: string) => Promise<void>;
  handleLogout: () => Promise<void>;
  /**
   * Recarrega a grade do CAGR. `skipConfirm`: quem chama já pediu confirmação (ex.: o
   * aviso de semestre novo), então vai direto ao login do CAS se o token expirou.
   */
  /** `minSemester`: só aplica a grade se o CAGR já devolver esse semestre ou posterior. */
  reloadSubjects: (options?: {
    skipConfirm?: boolean;
    minSemester?: number;
  }) => Promise<{ semester: number | null; subjects: Subject[]; applied: boolean }>;
  handleForcedAuthentication: (code: string, state: string | undefined) => Promise<void>;
  /** Sessão da comunidade acabou: entra de novo no idUFSC só para recriá-la. */
  reconnectCommunitySession: () => Promise<void>;
  unifiedAuth: {
    visible: boolean;
    authorizationUrl: string | null;
    redirectUri: string;
    onComplete: (result: UnifiedAuthResult) => void;
    onCancel: () => void;
  };
}

export const useCAGRLogin = (): UseCAGRLoginResult => {
  const {
    setUser,
    setSubjects,
    clearEnvironment,
    isAuthenticated,
    setIsAuthenticated,
    setSemester,
  } = useEnvironmentStore();
  const { clearCalendar, addClassItem } = useCalendar();
  const posthog = usePostHog();
  const router = useRouter();
  const { t } = useTranslation();
  const { confirm } = useActionSheet();

  const [isLoading, setIsLoading] = useState(false);
  const [unifiedAuthState, setUnifiedAuthState] = useState<{
    visible: boolean;
    authorizationUrl: string | null;
  }>({ visible: false, authorizationUrl: null });

  const saveAccessToken = async (token: string | null) => {
    try {
      if (token) {
        await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, token);
      } else {
        await SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY);
      }
    } catch (error) {
      console.error('Error saving access token:', error);
    }
  };

  // `state` e PKCE gerados pelo expo-auth-session a cada pedido (nada fixo no bundle).
  const [request, response, promptAsync] = AuthSession.useAuthRequest(
    {
      clientId: CLIENT_ID!,
      redirectUri: REDIRECT_URI,
      responseType: 'code',
    },
    discovery
  );

  /** Abre o CAS guardando o pedido, para o retorno por deep link (Android) ser validado. */
  const startCasLogin = async (extra?: Pick<PendingLogin, 'purpose' | 'minSemester'>) => {
    await savePendingLogin(request, extra);
    return promptAsync();
  };

  useEffect(() => {
    if (isAuthenticated) return;
    if (response?.type === 'success') {
      // O expo-auth-session já conferiu o `state` deste retorno.
      SecureStore.deleteItemAsync(PENDING_LOGIN_KEY).catch(() => {});
      handleAuthentication(response.params.code, request?.codeVerifier);
    } else if (response) {
      console.log('Authentication was not successful:', response.type);
      setIsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [response]);

  const applyAuthenticatedPayload = async (
    payload: {
      jwt: string;
      refreshToken: string;
      expiresAt: number;
      cagrAccessToken: string | null;
      cagrLinked: boolean;
      user: {
        id: string;
        convexUserId: string;
        name: string;
        displayName: string;
        enrollmentNumber: string;
        /** Campus de vínculo, decidido no servidor pelo CAGR. */
        campus: string;
      };
      semester: number | null;
      subjects: Subject[];
    },
    { applySchedule = true }: { applySchedule?: boolean } = {}
  ) => {
    await setConvexSession({
      jwt: payload.jwt,
      refreshToken: payload.refreshToken,
      expiresAt: payload.expiresAt,
    });

    if (payload.cagrAccessToken) {
      await saveAccessToken(payload.cagrAccessToken);
    }

    const user: User = {
      id: payload.user.id,
      convexUserId: payload.user.convexUserId,
      name: payload.user.name,
      displayName: payload.user.displayName,
      enrollmentNumber: payload.user.enrollmentNumber,
      cagrLinked: payload.cagrLinked,
    };

    // Antes da grade: o calendário acadêmico das aulas sai do campus de vínculo.
    useEnvironmentStore.getState().setHomeCampus(payload.user.campus as Campus);
    setUser(user);
    // Na recarga da grade quem decide se aplica é o `reloadSubjects` (ver `minSemester`).
    // Sem CAGR a grade é a que a pessoa montou à mão: não mexe.
    if (applySchedule && payload.cagrLinked) {
      if (payload.semester !== null) {
        setSemester(payload.semester);
      }
      setSubjects(payload.subjects);
    }
  };

  const handleDevLogin = async () => {
    setIsLoading(true);
    try {
      if (isConvexConfigured) {
        // Sem fallback para o mock aqui: sem sessão Convex a Comunidade e o perfil ficam
        // vazios/carregando. Se o login de dev falhar, a tela mostra o erro.
        const result = await convexHttp.action(api.authActions.loginDemoReviewer, {
          reviewCode: 'dev',
        });
        await applyAuthenticatedPayload(result);
        const calendarItems = generateSemesterCalendarFromPlan(result.subjects, getSemesterPlan());
        calendarItems.forEach((item) => addClassItem(item));
        setIsAuthenticated(true);
        return;
      }

      const userInfo = await mockFetchUserInformation();
      setUser(userInfo);

      const userSubjects = await mockFetchSubjects();
      setSubjects(userSubjects);

      const calendarItems = generateSemesterCalendarFromPlan(userSubjects, getSemesterPlan());
      calendarItems.forEach((item) => addClassItem(item));

      setIsAuthenticated(true);
    } finally {
      setIsLoading(false);
    }
  };

  const handleReviewerLogin = async (reviewCode: string) => {
    setIsLoading(true);
    try {
      if (!isConvexConfigured) {
        throw new Error('Convex não configurado.');
      }
      const result = await convexHttp.action(api.authActions.loginDemoReviewer, {
        reviewCode: reviewCode.trim(),
      });
      await applyAuthenticatedPayload(result);
      const calendarItems = generateSemesterCalendarFromPlan(result.subjects, getSemesterPlan());
      calendarItems.forEach((item) => addClassItem(item));
      setIsAuthenticated(true);
      router.replace('/(app)/(tabs)/(home)');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogin = async ({
    onSuccess,
    isGuest = false,
  }: {
    onSuccess: () => void;
    isGuest?: boolean;
  }) => {
    setIsLoading(true);
    try {
      if (isDev || isGuest) {
        await handleDevLogin();
        onSuccess();
      } else {
        if (!request) {
          throw new Error('Auth request not ready');
        }
        const authorizationUrl = await request.makeAuthUrlAsync(discovery);
        await savePendingLogin(request);
        setUnifiedAuthState({ visible: true, authorizationUrl });
      }
    } catch (error) {
      console.error('Error during login:', error);
      setIsLoading(false);
      throw error;
    }
  };

  const handleAuthentication = async (code: string, codeVerifier?: string) => {
    setIsLoading(true);
    try {
      const result = await exchangeCode(code, codeVerifier);

      await applyAuthenticatedPayload(result);
      posthog.capture('login_completed', {
        method: result.cagrLinked ? 'cagr' : 'manual',
        new_user: !!result.user.isNewUser,
      });

      setTimeout(() => {
        setIsAuthenticated(true);
        // Só na conta nova: quem já montou a grade à mão não precisa ver de novo.
        if (!result.cagrLinked && result.user.isNewUser) {
          Alert.alert(t('cagrLogin.noCagrTitle'), t('cagrLogin.noCagrMessage'));
        }
        if (!result.user.profileCompleted) {
          router.replace('/profile-setup');
        } else {
          router.replace({
            pathname: '/manage-subjects',
            params: { fromOnboarding: 'true' },
          });
        }
      }, 600);
      // Segura o spinner até a navegação acontecer.
      setTimeout(() => setIsLoading(false), 1500);
    } catch (error) {
      console.error('Authentication error:', error);
      posthog.capture('error_cagr_authentication', {
        error: error instanceof Error ? error.message : String(error),
      });
      // Antes o spinner só parava e nada mais acontecia: a pessoa não sabia se
      // tinha dado certo. Agora diz o que houve e deixa tentar de novo.
      setIsLoading(false);
      Alert.alert(t('cagrLogin.loginFailedTitle'), t('cagrLogin.loginFailedMessage'));
    }
  };

  const leaveDeepLinkRoute = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(app)/(tabs)/(home)');
  };

  /** Retorno do CAS por deep link (Android): só vale para um login aberto pelo app. */
  const handleForcedAuthentication = async (code: string, state: string | undefined) => {
    const pending = await takePendingLogin(state);
    if (!pending) {
      console.warn('Retorno OAuth ignorado: nenhum login pendente com esse state.');
      return;
    }

    // Recarga da grade em andamento nesta sessão: entrega o código a quem pediu.
    if (reauthWaiter && reauthWaiter.state === pending.state) {
      reauthWaiter.resolve({ code, codeVerifier: pending.codeVerifier });
      reauthWaiter = null;
      leaveDeepLinkRoute();
      return;
    }

    // Reautenticação pedida antes de o Android matar o app: termina ela aqui, sem
    // refazer o onboarding (que levaria a "Editar disciplinas" sem regenerar a grade).
    const isReauth = pending.purpose === 'reload' || pending.purpose === 'community';
    if (isReauth && useEnvironmentStore.getState().isAuthenticated) {
      setIsLoading(true);
      try {
        const exchanged = await exchangeCode(code, pending.codeVerifier);
        await applyAuthenticatedPayload(exchanged, { applySchedule: false });
        if (
          pending.purpose === 'reload' &&
          exchanged.cagrLinked &&
          semesterReached(exchanged.semester, pending.minSemester)
        ) {
          await applySchedule(exchanged.semester, exchanged.subjects);
        }
      } catch (error) {
        console.error('Error finishing schedule reload from deep link:', error);
        Alert.alert(t('common.error'), t('settings.reloadErrorMessage'));
      } finally {
        setIsLoading(false);
        leaveDeepLinkRoute();
      }
      return;
    }

    await handleAuthentication(code, pending.codeVerifier);
  };

  const handleUnifiedAuthComplete = async (result: UnifiedAuthResult) => {
    setUnifiedAuthState({ visible: false, authorizationUrl: null });
    SecureStore.deleteItemAsync(PENDING_LOGIN_KEY).catch(() => {});
    if (request?.state && result.state && result.state !== request.state) {
      setIsLoading(false);
      Alert.alert(t('cagrLogin.loginFailedTitle'), t('cagrLogin.loginFailedMessage'));
      return;
    }
    await handleAuthentication(result.code, request?.codeVerifier);
  };

  const handleUnifiedAuthCancel = () => {
    setUnifiedAuthState({ visible: false, authorizationUrl: null });
    SecureStore.deleteItemAsync(PENDING_LOGIN_KEY).catch(() => {});
    setIsLoading(false);
  };

  const handleLogout = async () => {
    // Cada passo com prazo e erro isolado: um passo travado (Keychain, rede, módulo nativo)
    // não pode deixar a pessoa logada. `clearEnvironment` sempre roda e tira ela do app.
    const step = async (
      label: string,
      run: () => Promise<unknown>,
      ms = LOGOUT_STEP_TIMEOUT_MS
    ) => {
      try {
        await withTimeout(run(), ms, label);
      } catch (error) {
        console.warn(`Logout step failed (${label}):`, error);
      }
    };
    try {
      await step('access token', () => saveAccessToken(null));
      await step('moodle background sync', unregisterMoodleBackgroundSync);
      await step('moodle data', () => useMoodleStore.getState().clearMoodle());
      await step('local reminders', cancelAllLocalReminders);
      await step('convex session', clearConvexSession, LOGOUT_CONVEX_TIMEOUT_MS);
    } finally {
      clearEnvironment();
      await step('calendar', clearCalendar);
    }
  };

  const confirmReauthentication = (): Promise<boolean> =>
    confirm({
      title: t('cagrLogin.reauthRequiredTitle'),
      message: t('cagrLogin.reauthRequiredMessage'),
      confirmLabel: t('cagrLogin.loginAgain'),
    });

  // O campus de vínculo vem do CAGR, no servidor: o app não manda o campus.
  const exchangeCode = (code: string, codeVerifier?: string) =>
    convexHttp.action(api.authActions.exchangeCagrCode, {
      code,
      redirectUri: REDIRECT_URI,
      codeVerifier,
    });

  const waitForDeepLink = (deepLink: Promise<{ code: string; codeVerifier?: string }>) =>
    Promise.race([
      deepLink,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), DEEP_LINK_WAIT_MS)),
    ]);

  const reauthenticateViaConvex = async (
    skipConfirm = false,
    { purpose = 'reload', minSemester }: Pick<PendingLogin, 'purpose' | 'minSemester'> = {}
  ) => {
    const confirmed = skipConfirm || (await confirmReauthentication());
    if (!confirmed) {
      throw Object.assign(new Error(t('cagrLogin.authCancelled')), { cancelledByUser: true });
    }

    const state = request?.state;
    let delivered = false;
    const deepLink = new Promise<{ code: string; codeVerifier?: string }>((resolve) => {
      reauthWaiter = state
        ? {
            state,
            resolve: (value) => {
              delivered = true;
              resolve(value);
            },
          }
        : null;
    });

    try {
      const result = await startCasLogin({ purpose, minSemester });
      let auth: { code: string; codeVerifier?: string } | null = null;
      if (result?.type === 'success') {
        SecureStore.deleteItemAsync(PENDING_LOGIN_KEY).catch(() => {});
        auth = { code: result.params.code, codeVerifier: request?.codeVerifier };
      } else if (
        Platform.OS === 'android' &&
        (result?.type === 'dismiss' || result?.type === 'cancel') &&
        (reauthWaiter || delivered)
      ) {
        auth = await waitForDeepLink(deepLink);
      }
      if (!auth) {
        throw new Error(t('cagrLogin.authFailed'));
      }

      const exchanged = await exchangeCode(auth.code, auth.codeVerifier);
      await applyAuthenticatedPayload(exchanged, { applySchedule: false });
      return {
        semester: exchanged.semester,
        subjects: exchanged.subjects,
        cagrLinked: exchanged.cagrLinked,
      };
    } finally {
      reauthWaiter = null;
      // Um deep link tardio fica sem pedido pendente e é ignorado (só o app morto mantém).
      SecureStore.deleteItemAsync(PENDING_LOGIN_KEY).catch(() => {});
    }
  };

  const applySchedule = async (semester: number | null, userSubjects: Subject[]) => {
    if (semester !== null) setSemester(semester);
    setSubjects(userSubjects);
    await rebuildLocalSchedule(userSubjects);
  };

  const reloadSubjects = async ({
    skipConfirm = false,
    minSemester,
  }: { skipConfirm?: boolean; minSemester?: number } = {}) => {
    setIsLoading(true);
    try {
      const token = await SecureStore.getItemAsync(ACCESS_TOKEN_KEY);

      let fetched: { semester: number | null; subjects: Subject[]; cagrLinked: boolean } | null =
        null;
      if (token && isConvexConfigured) {
        try {
          // O servidor lê a grade no CAGR e atualiza as matrículas (salas de matéria).
          const synced = await convex.action(api.authActions.syncEnrollmentsFromCagr, {
            cagrAccessToken: token,
          });
          useEnvironmentStore.getState().setHomeCampus(synced.campus as Campus);
          fetched = synced;
        } catch {
          // Token expirado — reautentica no CAS via Convex Action.
        }
      }

      if (!fetched) {
        fetched = await reauthenticateViaConvex(skipConfirm, { purpose: 'reload', minSemester });
      }

      // Fora do try acima: um erro aqui não deve abrir o login do CAS à toa.
      // Sem CAGR (pós, por exemplo) não há grade para trazer: a manual fica.
      const applied = fetched.cagrLinked && semesterReached(fetched.semester, minSemester);
      if (applied) {
        await applySchedule(fetched.semester, fetched.subjects);
      }
      return { ...fetched, applied };
    } catch (error) {
      console.error('Error reloading subjects:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const reconnectCommunitySession = async () => {
    setIsLoading(true);
    try {
      await reauthenticateViaConvex(true, { purpose: 'community' });
    } catch (error) {
      console.error('Error reconnecting community session:', error);
      Alert.alert(t('cagrLogin.loginFailedTitle'), t('cagrLogin.loginFailedMessage'));
    } finally {
      setIsLoading(false);
    }
  };

  return {
    isAuthenticated,
    isLoading,
    handleLogin,
    handleReviewerLogin,
    handleLogout,
    reloadSubjects,
    handleForcedAuthentication,
    reconnectCommunitySession,
    unifiedAuth: {
      visible: unifiedAuthState.visible,
      authorizationUrl: unifiedAuthState.authorizationUrl,
      redirectUri: REDIRECT_URI,
      onComplete: handleUnifiedAuthComplete,
      onCancel: handleUnifiedAuthCancel,
    },
  };
};

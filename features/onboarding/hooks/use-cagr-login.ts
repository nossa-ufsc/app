import * as AuthSession from 'expo-auth-session';
import { useEffect, useState } from 'react';
import * as WebBrowser from 'expo-web-browser';
import * as SecureStore from 'expo-secure-store';
import { Subject, User } from '@/types';
import { useEnvironmentStore } from '../../../utils/use-environment-store';
import { generateSemesterCalendarFromPlan } from '../../../features/calendar/utils/generate-semester-calendar';
import { getSemesterPlan } from '../../../features/calendar/hooks/use-semester-plan';
import { withScheduleLock } from '../../../utils/use-rebuild-schedule';
import { useCalendar } from '../../../features/calendar/hooks/use-calendar';
import { useNotifications } from '@/utils/use-notifications';
import { convex, convexHttp, isConvexConfigured } from '@/utils/convex';
import { clearConvexSession, setConvexSession } from '@/utils/convex-auth';
import { api } from '@/convex/_generated/api';
import { mockFetchSubjects, mockFetchUserInformation } from '../mocks/cagr-api';
import { usePostHog } from 'posthog-react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Alert } from 'react-native';
import { useActionSheet } from '@/ui/action-sheet';

// Temporarily disabled so the real CAGR OAuth flow runs in dev builds (instead of
// the mock login). Set back to `__DEV__` to restore the dev mock. Guest mode still
// uses the mocks regardless.
const isDev = false;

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

type PendingLogin = { state: string; codeVerifier?: string; createdAt: number };

const savePendingLogin = async (request: AuthSession.AuthRequest | null) => {
  if (!request?.state) return;
  const pending: PendingLogin = {
    state: request.state,
    codeVerifier: request.codeVerifier,
    createdAt: Date.now(),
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
  reloadSubjects: (options?: {
    skipConfirm?: boolean;
  }) => Promise<{ semester: number | null; subjects: Subject[] }>;
  handleForcedAuthentication: (code: string, state: string | undefined) => Promise<void>;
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
  const { clearCalendar, addClassItem, clearCalendarWithoutNotification } = useCalendar();
  const { cancelAllNotifications, generateClassesNotifications } = useNotifications();
  const posthog = usePostHog();
  const router = useRouter();
  const { t } = useTranslation();
  const { confirm } = useActionSheet();

  const [isLoading, setIsLoading] = useState(false);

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
  const startCasLogin = async () => {
    await savePendingLogin(request);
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

  const applyAuthenticatedPayload = async (payload: {
    jwt: string;
    refreshToken: string;
    expiresAt: number;
    cagrAccessToken: string | null;
    user: {
      id: string;
      convexUserId: string;
      name: string;
      displayName: string;
      enrollmentNumber: string;
    };
    semester: number | null;
    subjects: Subject[];
  }) => {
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
    };

    if (payload.semester !== null) {
      setSemester(payload.semester);
    }
    setUser(user);
    setSubjects(payload.subjects);
  };

  const handleDevLogin = async () => {
    setIsLoading(true);
    try {
      if (isConvexConfigured) {
        // Sem fallback para o mock aqui: sem sessão Convex a Comunidade e o perfil ficam
        // vazios/carregando. Se o login de dev falhar, a tela mostra o erro.
        const campus = useEnvironmentStore.getState().campus ?? undefined;
        const result = await convexHttp.action(api.authActions.loginDemoReviewer, {
          reviewCode: 'dev',
          campus,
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
      const campus = useEnvironmentStore.getState().campus ?? undefined;
      const result = await convexHttp.action(api.authActions.loginDemoReviewer, {
        reviewCode: reviewCode.trim(),
        campus,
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
        const result = await startCasLogin();
        if (!result) {
          throw new Error('No response from authentication');
        }
        // Fechar a tela do idUFSC é escolha da pessoa, não erro: só para o spinner.
        if (result.type === 'cancel' || result.type === 'dismiss') {
          setIsLoading(false);
          return;
        }
        if (result.type !== 'success') {
          throw new Error(`Authentication failed: ${result.type}`);
        }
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
      const campus = useEnvironmentStore.getState().campus ?? undefined;
      const result = await convexHttp.action(api.authActions.exchangeCagrCode, {
        code,
        redirectUri: REDIRECT_URI,
        codeVerifier,
        campus,
      });

      await applyAuthenticatedPayload(result);

      setTimeout(() => {
        setIsAuthenticated(true);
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

  /** Retorno do CAS por deep link (Android): só vale para um login aberto pelo app. */
  const handleForcedAuthentication = async (code: string, state: string | undefined) => {
    const pending = await takePendingLogin(state);
    if (!pending) {
      console.warn('Retorno OAuth ignorado: nenhum login pendente com esse state.');
      return;
    }
    await handleAuthentication(code, pending.codeVerifier);
  };

  const handleLogout = async () => {
    await saveAccessToken(null);
    await cancelAllNotifications();
    await clearConvexSession();
    clearEnvironment();
    clearCalendar();
  };

  const confirmReauthentication = (): Promise<boolean> =>
    confirm({
      title: t('cagrLogin.reauthRequiredTitle'),
      message: t('cagrLogin.reauthRequiredMessage'),
      confirmLabel: t('cagrLogin.loginAgain'),
    });

  const reauthenticateViaConvex = async (skipConfirm = false) => {
    const confirmed = skipConfirm || (await confirmReauthentication());
    if (!confirmed) {
      throw Object.assign(new Error(t('cagrLogin.authCancelled')), { cancelledByUser: true });
    }
    const result = await startCasLogin();
    if (!result || result.type !== 'success') {
      throw new Error(t('cagrLogin.authFailed'));
    }
    SecureStore.deleteItemAsync(PENDING_LOGIN_KEY).catch(() => {});
    const { code } = result.params;
    const campus = useEnvironmentStore.getState().campus ?? undefined;
    const exchanged = await convexHttp.action(api.authActions.exchangeCagrCode, {
      code,
      redirectUri: REDIRECT_URI,
      codeVerifier: request?.codeVerifier,
      campus,
    });
    await applyAuthenticatedPayload(exchanged);
    return { semester: exchanged.semester, subjects: exchanged.subjects };
  };

  const rebuildSchedule = async (semester: number | null, userSubjects: Subject[]) => {
    if (semester !== null) setSemester(semester);
    setSubjects(userSubjects);

    await withScheduleLock(async () => {
      clearCalendarWithoutNotification();
      await cancelAllNotifications();

      const calendarItems = generateSemesterCalendarFromPlan(userSubjects, getSemesterPlan());
      calendarItems.forEach((item) => addClassItem(item));
      await generateClassesNotifications(calendarItems);
    });
  };

  const reloadSubjects = async ({ skipConfirm = false }: { skipConfirm?: boolean } = {}) => {
    setIsLoading(true);
    try {
      const token = await SecureStore.getItemAsync(ACCESS_TOKEN_KEY);

      if (token && isConvexConfigured) {
        try {
          // O servidor lê a grade no CAGR e atualiza as matrículas (salas de matéria).
          const { semester, subjects } = await convex.action(
            api.authActions.syncEnrollmentsFromCagr,
            { cagrAccessToken: token }
          );
          await rebuildSchedule(semester, subjects);
          return { semester, subjects };
        } catch {
          // Token expirado — reautentica no CAS via Convex Action.
        }
      }

      const { semester, subjects } = await reauthenticateViaConvex(skipConfirm);
      await rebuildSchedule(semester, subjects);
      return { semester, subjects };
    } catch (error) {
      console.error('Error reloading subjects:', error);
      throw error;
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
  };
};

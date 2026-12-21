import '../global.css';
import 'expo-dev-client';
import { ActionSheetProvider } from '@/ui/action-sheet';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { ToastProvider } from '@/ui/toast';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { Slot, ThemeProvider as NavThemeProvider, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConvexProviderWithAuth } from 'convex/react';
import { I18nextProvider } from 'react-i18next';

import { useColorScheme, useInitialAndroidBarSync } from '@/utils/use-color-scheme';
import { NAV_THEME } from '@/theme';
import { posthogStorage } from '@/utils/posthog-storage';
import { i18n } from '@/utils/i18n';
import { convex } from '@/utils/convex';
import { useConvexCustomAuth } from '@/utils/convex-auth';
import { ReduceMotionSync } from '@/utils/reduce-motion';
import { useEnvironmentStorageReady } from '@/utils/use-environment-store';
import { PostHogProvider, usePostHog } from 'posthog-react-native';
import * as Notifications from 'expo-notifications';
// Tela de erro traduzida, com "Tentar de novo" (o padrão do expo-router é em inglês).
export { ErrorBoundary } from '@/ui/error-boundary';

const queryClient = new QueryClient();

// Push e lembretes com o app aberto aparecem como banner. Fica aqui, na carga do app: o toque
// é tratado em `NotificationNavigator` (layout autenticado).
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

// Em desenvolvimento o PostHog já roda com `disabled: true`, mas o provider lança
// se `apiKey` for undefined. O placeholder permite iniciar o app sem .env.
const posthogApiKey =
  process.env.EXPO_PUBLIC_POSTHOG_API_KEY ?? (__DEV__ ? 'phc-dev-placeholder' : undefined);

// Manda o padrão da rota (`/post/[id]`), não o caminho preenchido (`/post/abc123`),
// para cada post/perfil não virar uma tela diferente no PostHog. Grupos como
// `(app)` e `(tabs)` saem do nome.
function ExpoRouterScreenTracker() {
  const segments = useSegments();
  const posthog = usePostHog();
  const screenName = '/' + segments.filter((s) => !s.startsWith('(')).join('/');

  useEffect(() => {
    posthog?.screen(screenName);
  }, [screenName, posthog]);

  return null;
}

export default function RootLayout() {
  useInitialAndroidBarSync();
  const { colorScheme, isDarkColorScheme } = useColorScheme();
  // Se o armazenamento do aparelho ainda não abriu, espera em vez de mostrar o app deslogado.
  const storageReady = useEnvironmentStorageReady();

  return (
    <>
      <ReduceMotionSync />
      <StatusBar
        key={`root-status-bar-${isDarkColorScheme ? 'light' : 'dark'}`}
        style={isDarkColorScheme ? 'light' : 'dark'}
      />
      <I18nextProvider i18n={i18n}>
        <PostHogProvider
          apiKey={posthogApiKey}
          autocapture={{ captureScreens: false }}
          options={{
            host: 'https://us.i.posthog.com',
            disabled: __DEV__,
            customStorage: posthogStorage,
            errorTracking: {
              autocapture: {
                uncaughtExceptions: true,
                unhandledRejections: true,
                // Sem console: o ErrorBoundary já manda o erro de render, e o
                // console.error do React o duplicaria.
                console: [],
                nativeCrashes: true,
                androidNdkCrashes: true,
              },
            },
          }}>
          <ExpoRouterScreenTracker />
          <GestureHandlerRootView style={{ flex: 1 }}>
            {/* Teclado medido no nativo (Android edge-to-edge, sheets do iOS, iPad). */}
            <KeyboardProvider>
              <ConvexProviderWithAuth client={convex} useAuth={useConvexCustomAuth}>
                <QueryClientProvider client={queryClient}>
                  <BottomSheetModalProvider>
                    <ToastProvider>
                      <ActionSheetProvider>
                        <NavThemeProvider value={NAV_THEME[colorScheme]}>
                          {storageReady ? <Slot /> : null}
                        </NavThemeProvider>
                      </ActionSheetProvider>
                    </ToastProvider>
                  </BottomSheetModalProvider>
                </QueryClientProvider>
              </ConvexProviderWithAuth>
            </KeyboardProvider>
          </GestureHandlerRootView>
        </PostHogProvider>
      </I18nextProvider>
    </>
  );
}

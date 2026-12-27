import { Redirect, Stack } from 'expo-router';
import { Platform } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ThemeToggle } from '@/ui/theme-toggle';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { useSyncAcademicCalendar } from '@/features/calendar/hooks/use-sync-academic-calendar';
import { useWidgetSync } from '@/features/widgets/use-widget-sync';
import { usePushRegistration } from '@/features/notifications/use-push-registration';
import { NotificationNavigator } from '@/features/notifications/use-notification-navigation';
import { useStackAnimation } from '@/utils/reduce-motion';
import { useLocalRemindersTopUp } from '@/utils/local-reminders';
import { useHomeCampusSync } from '@/utils/use-home-campus-sync';
import { useMoodleSync } from '@/features/moodle/hooks/use-moodle-sync';
import { useMyAttendanceSync } from '@/features/events/hooks/use-event-attendance';

export default function AppLayout() {
  const isAuthenticated = useEnvironmentStore((state) => state.isAuthenticated);
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  useHomeCampusSync();
  useMyAttendanceSync();
  useSyncAcademicCalendar();
  useWidgetSync();
  usePushRegistration();
  useLocalRemindersTopUp();
  useMoodleSync();
  const pushAnimation = useStackAnimation('ios_from_right'); // for android
  const modalAnimation = useStackAnimation('fade_from_bottom'); // for android

  // iOS: header transparente para o sistema desfocar o conteúdo que rola por
  // baixo (scroll edge effect no iOS 26, material blur antes disso).
  const blurredHeader =
    Platform.OS === 'ios'
      ? {
          headerTransparent: true,
          headerBlurEffect:
            Number(Platform.Version) >= 26 ? undefined : ('systemChromeMaterial' as const),
        }
      : { headerStyle: { backgroundColor: colors.background } };
  const subjectScreenOptions = {
    headerBackButtonDisplayMode: 'minimal' as const,
    headerShadowVisible: false,
    ...blurredHeader,
  };

  const stackedTabOptions = {
    headerBackButtonDisplayMode: 'minimal' as const,
    headerShadowVisible: false,
    headerStyle: { backgroundColor: colors.background },
  };

  if (!isAuthenticated) {
    return <Redirect href="/onboarding" />;
  }

  return (
    <>
      <NotificationNavigator />
      <Stack screenOptions={{ animation: pushAnimation }}>
        {/* O título não aparece (sem header), mas vira o rótulo do botão voltar
          das telas empilhadas: sem ele o VoiceOver lê "(tabs)". */}
        <Stack.Screen name="(tabs)" options={{ ...TABS_OPTIONS, title: t('common.back') }} />
        <Stack.Screen name="subject/[id]" options={{ ...subjectScreenOptions, title: '' }} />
        <Stack.Screen
          name="absences/[id]"
          options={{ ...subjectScreenOptions, title: t('absences.title') }}
        />
        <Stack.Screen
          name="grades/[id]"
          options={{ ...subjectScreenOptions, title: t('grades.title') }}
        />
        <Stack.Screen
          name="modal"
          options={{
            presentation: 'modal',
            animation: modalAnimation,
            title: t('settings.title'),
            headerRight: () => <ThemeToggle />,
          }}
        />
        <Stack.Screen
          name="notification-preferences"
          options={{ title: t('settings.communityNotifications') }}
        />
        {/* Tem pilha e cabeçalho próprios. */}
        <Stack.Screen name="customize" options={{ presentation: 'modal', headerShown: false }} />
        <Stack.Screen
          name="manage-subjects"
          options={{
            title: t('subjects.editSubjects'),
          }}
        />
        <Stack.Screen
          name="add-subject"
          options={{
            title: t('subjects.addSubject'),
            headerBackButtonDisplayMode: 'minimal',
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="event/[id]"
          options={{
            presentation: 'modal',
            animation: modalAnimation,
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="event-attendees/[id]"
          options={{
            // Título padrão também para o ErrorBoundary (a tela troca por "Quem foi").
            title: t('attendance.title'),
            headerBackButtonDisplayMode: 'minimal',
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="new-event"
          options={{
            presentation: 'modal',
            animation: modalAnimation,
            gestureEnabled: false,
            title: t('events.newEvent'),
          }}
        />
        <Stack.Screen
          name="calendar-item"
          options={{
            presentation: 'modal',
            animation: modalAnimation,
            gestureEnabled: false,
          }}
        />
        <Stack.Screen
          name="edit-grade-items"
          options={{
            presentation: 'modal',
            animation: modalAnimation,
            gestureEnabled: false,
          }}
        />
        <Stack.Screen
          name="profile-setup"
          options={{
            headerBackVisible: false,
            gestureEnabled: false,
          }}
        />
        <Stack.Screen
          name="edit-profile"
          options={{
            presentation: 'modal',
            animation: modalAnimation,
            gestureEnabled: false,
          }}
        />
        <Stack.Screen
          name="me"
          options={{
            title: t('profile.hub.title'),
            headerBackButtonDisplayMode: 'minimal',
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="profile/[id]"
          options={{
            headerBackButtonDisplayMode: 'minimal',
          }}
        />
        <Stack.Screen
          name="post/[id]"
          options={{
            title: '',
            headerBackButtonDisplayMode: 'minimal',
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="edit-post"
          options={{
            presentation: 'modal',
            animation: modalAnimation,
            gestureEnabled: false,
          }}
        />
        <Stack.Screen
          name="post-history"
          options={{ headerBackButtonDisplayMode: 'minimal', headerShadowVisible: false }}
        />
        <Stack.Screen
          name="new-post"
          options={{
            presentation: 'modal',
            animation: modalAnimation,
            gestureEnabled: false,
          }}
        />
        <Stack.Screen
          name="room/[id]"
          options={{ headerBackButtonDisplayMode: 'minimal', headerShadowVisible: false }}
        />
        <Stack.Screen
          name="classmates/[id]"
          options={{ headerBackButtonDisplayMode: 'minimal', headerShadowVisible: false }}
        />
        <Stack.Screen
          name="deadlines/[id]"
          options={{ headerBackButtonDisplayMode: 'minimal', headerShadowVisible: false }}
        />
        <Stack.Screen
          name="forum-search"
          options={{ headerBackButtonDisplayMode: 'minimal', headerShadowVisible: false }}
        />
        <Stack.Screen
          name="saved-posts"
          options={{ headerBackButtonDisplayMode: 'minimal', headerShadowVisible: false }}
        />
        <Stack.Screen
          name="share-deadline"
          options={{
            presentation: 'modal',
            animation: modalAnimation,
            gestureEnabled: false,
          }}
        />
        <Stack.Screen
          name="menu"
          options={{
            headerBackButtonDisplayMode: 'minimal',
          }}
        />
        {/* Conteúdo das abas como tela empilhada (features/tab-bar/utils/open-tab.ts). */}
        <Stack.Screen
          name="events-list"
          options={{ ...stackedTabOptions, title: t('tabs.events') }}
        />
        <Stack.Screen name="forum" options={{ ...stackedTabOptions, title: t('tabs.community') }} />
        <Stack.Screen
          name="campus-map"
          options={{
            ...stackedTabOptions,
            title: t('tabs.map'),
            // Arrastar o mapa para o lado não pode fechar a tela; a borda continua voltando.
            fullScreenGestureEnabled: false,
          }}
        />
        <Stack.Screen
          name="moodle-materials/[id]"
          options={{
            headerBackButtonDisplayMode: 'minimal',
            headerShadowVisible: false,
          }}
        />
      </Stack>
    </>
  );
}

const TABS_OPTIONS = {
  headerShown: false,
} as const;

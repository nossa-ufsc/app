import { useColorScheme } from '@/utils/use-color-scheme';
import { useStackAnimation } from '@/utils/reduce-motion';
import { NewsModal } from '@/features/news/news-modal';
import { SemesterTransitionSheet } from '@/features/semester-transition/components/semester-transition-sheet';
import { MoodleAutoSyncSheet } from '@/features/semester-transition/components/moodle-auto-sync-sheet';
import { Stack } from 'expo-router';
import { Platform } from 'react-native';
import { useTranslation } from 'react-i18next';

export default function HomeLayout() {
  const { colors } = useColorScheme();
  const animation = useStackAnimation('default');
  const { t } = useTranslation();
  return (
    <>
      <Stack screenOptions={{ ...SCREEN_OPTIONS, animation }}>
        <Stack.Screen name="index" options={{ headerShown: false, title: t('tabs.home') }} />
        <Stack.Screen
          name="subject/[id]"
          options={{
            headerBackButtonDisplayMode: 'minimal',
            // iOS: transparent header so the system blurs the content scrolling
            // under it (scroll edge effect on iOS 26, material blur before that).
            ...(Platform.OS === 'ios'
              ? {
                  headerTransparent: true,
                  headerBlurEffect:
                    Number(Platform.Version) >= 26 ? undefined : 'systemChromeMaterial',
                }
              : { headerStyle: { backgroundColor: colors.background } }),
            title: '',
          }}
        />
        <Stack.Screen
          name="absences/[id]"
          options={{
            headerBackButtonDisplayMode: 'minimal',
            title: t('absences.title'),
            ...(Platform.OS === 'ios'
              ? {
                  headerTransparent: true,
                  headerBlurEffect:
                    Number(Platform.Version) >= 26 ? undefined : 'systemChromeMaterial',
                }
              : { headerStyle: { backgroundColor: colors.background } }),
          }}
        />
        <Stack.Screen
          name="grades/[id]"
          options={{
            headerBackButtonDisplayMode: 'minimal',
            title: t('grades.title'),
            ...(Platform.OS === 'ios'
              ? {
                  headerTransparent: true,
                  headerBlurEffect:
                    Number(Platform.Version) >= 26 ? undefined : 'systemChromeMaterial',
                }
              : { headerStyle: { backgroundColor: colors.background } }),
          }}
        />
      </Stack>
      <NewsModal />
      <SemesterTransitionSheet />
      <MoodleAutoSyncSheet />
    </>
  );
}

const SCREEN_OPTIONS = {
  headerShadowVisible: false,
} as const;

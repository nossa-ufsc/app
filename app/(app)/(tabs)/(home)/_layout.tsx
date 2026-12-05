import { useColorScheme } from '@/utils/use-color-scheme';
import { useStackAnimation } from '@/utils/reduce-motion';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { getTabHeaderOptions } from '@/ui/header-button';
import { getHeaderTitleItems, HeaderTitle } from '@/ui/header-title';
import { ProfileButton } from '@/features/home/components/home-ui';
import { capitalize, useNow } from '@/features/home/hooks/use-home-today';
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
  const now = useNow();
  const weekday = capitalize(now.toLocaleDateString(getDateLocale(), { weekday: 'long' }));

  return (
    <>
      <Stack screenOptions={{ ...SCREEN_OPTIONS, animation }}>
        <Stack.Screen
          name="index"
          options={{
            ...getTabHeaderOptions(colors),
            headerLeft: () => <HeaderTitle title={weekday} />,
            unstable_headerLeftItems: () => getHeaderTitleItems(weekday),
            headerRight: () => <ProfileButton size={34} />,
            unstable_headerRightItems: () => [
              {
                type: 'custom' as const,
                element: <ProfileButton size={34} />,
                hidesSharedBackground: true,
              },
            ],
          }}
        />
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

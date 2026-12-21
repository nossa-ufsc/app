import { useColorScheme } from '@/utils/use-color-scheme';
import { useStackAnimation } from '@/utils/reduce-motion';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { getSettingsHeaderItems, getTabHeaderOptions, HeaderButton } from '@/ui/header-button';
import { getHeaderTitleItems, HeaderTitle } from '@/ui/header-title';
import { ProfileButton } from '@/features/home/components/home-ui';
import { capitalize, useNow } from '@/features/home/hooks/use-home-today';
import { NewsModal } from '@/features/news/news-modal';
import { SemesterTransitionSheet } from '@/features/semester-transition/components/semester-transition-sheet';
import { MoodleAutoSyncSheet } from '@/features/semester-transition/components/moodle-auto-sync-sheet';
import { router, Stack } from 'expo-router';
import { View } from 'react-native';

export default function HomeLayout() {
  const { colors } = useColorScheme();
  const animation = useStackAnimation('default');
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
            headerRight: () => (
              <View className="flex-row items-center gap-4">
                <ProfileButton size={30} />
                <HeaderButton onPress={() => router.push('/modal')} />
              </View>
            ),
            // Da esquerda para a direita: perfil e ajustes, como nas outras abas.
            unstable_headerRightItems: () => [
              {
                type: 'custom' as const,
                // Sem esconder o fundo: o avatar ganha o mesmo círculo de vidro da engrenagem.
                element: <ProfileButton size={30} />,
              },
              ...getSettingsHeaderItems(() => router.push('/modal')),
            ],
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

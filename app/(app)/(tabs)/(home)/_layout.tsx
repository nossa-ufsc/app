import { useColorScheme } from '@/utils/use-color-scheme';
import { useStackAnimation } from '@/utils/reduce-motion';
import { NewsModal } from '@/features/news/news-modal';
import { SemesterTransitionSheet } from '@/features/semester-transition/components/semester-transition-sheet';
import { Stack } from 'expo-router';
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
            headerStyle: { backgroundColor: colors.background },
            title: '',
          }}
        />
      </Stack>
      <NewsModal />
      <SemesterTransitionSheet />
    </>
  );
}

const SCREEN_OPTIONS = {
  headerShadowVisible: false,
} as const;

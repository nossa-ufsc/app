import { getSettingsHeaderItems, HeaderButton } from '@/ui/header-button';
import { getHeaderTitleItems, HeaderTitle } from '@/ui/header-title';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useStackAnimation } from '@/utils/reduce-motion';
import { router, Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

export default function EventsLayout() {
  const { colors } = useColorScheme();
  const animation = useStackAnimation('default');
  const { t } = useTranslation();
  return (
    <Stack screenOptions={{ ...SCREEN_OPTIONS, animation }}>
      <Stack.Screen
        name="events"
        options={{
          headerRight: () => <HeaderButton onPress={() => router.push('/modal')} />,
          unstable_headerRightItems: () => getSettingsHeaderItems(() => router.push('/modal')),
          headerLeft: () => <HeaderTitle title={t('tabs.events')} />,
          unstable_headerLeftItems: () => getHeaderTitleItems(t('tabs.events')),
          title: '',
          headerStyle: { backgroundColor: colors.background },
        }}
      />
    </Stack>
  );
}

const SCREEN_OPTIONS = {
  headerShadowVisible: false,
} as const;

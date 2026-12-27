import { useEventsHeader } from '@/features/events/hooks/use-events-header';
import { getTabHeaderOptions } from '@/ui/header-button';
import { getHeaderTitleItems, HeaderTitle } from '@/ui/header-title';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useStackAnimation } from '@/utils/reduce-motion';
import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

export default function EventsLayout() {
  const { colors } = useColorScheme();
  const animation = useStackAnimation('default');
  const { t } = useTranslation();
  const header = useEventsHeader({ settings: true });

  return (
    <Stack screenOptions={{ ...SCREEN_OPTIONS, animation }}>
      <Stack.Screen
        name="events"
        options={{
          ...getTabHeaderOptions(colors),
          headerLeft: () => <HeaderTitle title={t('tabs.events')} />,
          unstable_headerLeftItems: () => getHeaderTitleItems(t('tabs.events')),
          ...header,
        }}
      />
    </Stack>
  );
}

const SCREEN_OPTIONS = {
  headerShadowVisible: false,
} as const;

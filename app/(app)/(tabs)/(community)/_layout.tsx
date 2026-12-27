import { useCommunityHeader } from '@/features/community/hooks/use-community-header';
import { getTabHeaderOptions } from '@/ui/header-button';
import { getHeaderTitleItems, HeaderTitle } from '@/ui/header-title';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useStackAnimation } from '@/utils/reduce-motion';
import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

export default function CommunityLayout() {
  const { colors } = useColorScheme();
  const animation = useStackAnimation('default');
  const { t } = useTranslation();
  const header = useCommunityHeader({ settings: true });

  return (
    <Stack screenOptions={{ ...SCREEN_OPTIONS, animation }}>
      <Stack.Screen
        name="community"
        options={{
          ...getTabHeaderOptions(colors),
          headerLeft: () => <HeaderTitle title={t('tabs.community')} />,
          unstable_headerLeftItems: () => getHeaderTitleItems(t('tabs.community')),
          ...header,
        }}
      />
    </Stack>
  );
}

const SCREEN_OPTIONS = {
  headerShadowVisible: false,
} as const;

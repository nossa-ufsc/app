import { useMenuHeader } from '@/features/menu/hooks/use-menu-header';
import { getTabHeaderOptions } from '@/ui/header-button';
import { getHeaderTitleItems, HeaderTitle } from '@/ui/header-title';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useStackAnimation } from '@/utils/reduce-motion';
import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

export default function MenuTabLayout() {
  const { colors } = useColorScheme();
  const animation = useStackAnimation('default');
  const { t } = useTranslation();
  const header = useMenuHeader({ settings: true });

  return (
    <Stack screenOptions={{ ...SCREEN_OPTIONS, animation }}>
      <Stack.Screen
        name="menu-tab"
        options={{
          ...getTabHeaderOptions(colors),
          headerLeft: () => <HeaderTitle title={t('tabs.menuShort')} />,
          unstable_headerLeftItems: () => getHeaderTitleItems(t('tabs.menuShort')),
          ...header,
        }}
      />
    </Stack>
  );
}

const SCREEN_OPTIONS = {
  headerShadowVisible: false,
} as const;

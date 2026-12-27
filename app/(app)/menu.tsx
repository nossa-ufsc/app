import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useMenuHeader } from '@/features/menu/hooks/use-menu-header';
import { MenuHome } from '@/features/menu/screens/menu-home';
import { useColorScheme } from '@/utils/use-color-scheme';

export default function MenuRoute() {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const header = useMenuHeader({ settings: false });

  return (
    <>
      <Stack.Screen
        options={{
          title: t('tabs.menu'),
          headerStyle: { backgroundColor: colors.background },
          headerShadowVisible: false,
          ...header,
        }}
      />
      <MenuHome />
    </>
  );
}

export { ErrorBoundary } from '@/ui/error-boundary';

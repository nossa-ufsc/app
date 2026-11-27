import { Stack } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { MenuHome } from '@/features/menu/screens/menu-home';
import { RestaurantButton } from '@/features/menu/components/restaurant-button';
import { useMenuRestaurant } from '@/features/menu/hooks/use-menu-restaurant';
import { useColorScheme } from '@/utils/use-color-scheme';

export default function MenuRoute() {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { restaurants, selected, selectedKey, select } = useMenuRestaurant();
  const hasRestaurantPicker = restaurants.length > 1 && !!selected;

  return (
    <>
      <Stack.Screen
        options={{
          title: t('tabs.menu'),
          headerStyle: { backgroundColor: colors.background },
          headerShadowVisible: false,
          headerRight: hasRestaurantPicker ? () => <RestaurantButton /> : undefined,
          unstable_headerRightItems: hasRestaurantPicker
            ? () => [
                {
                  type: 'menu' as const,
                  label: selected.shortLabel,
                  changesSelectionAsPrimaryAction: true,
                  sharesBackground: false,
                  menu: {
                    title: t('menu.restaurant'),
                    items: restaurants.map((r) => ({
                      type: 'action' as const,
                      label: r.shortLabel,
                      state: (r.key === selectedKey ? 'on' : 'off') as 'on' | 'off',
                      onPress: () => {
                        select(r.key);
                        Haptics.selectionAsync();
                      },
                    })),
                  },
                },
              ]
            : undefined,
        }}
      />
      <MenuHome />
    </>
  );
}

export { ErrorBoundary } from '@/ui/error-boundary';

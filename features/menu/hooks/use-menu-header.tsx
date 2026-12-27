import { router } from 'expo-router';
import { View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';

import { getSettingsHeaderItems, HeaderButton } from '@/ui/header-button';
import { RestaurantButton } from '../components/restaurant-button';
import { useMenuRestaurant } from './use-menu-restaurant';

const openSettings = () => router.push('/modal');

/** Botões do cabeçalho do cardápio, na aba (com ajustes) e na tela empilhada. */
export const useMenuHeader = ({ settings }: { settings: boolean }) => {
  const { t } = useTranslation();
  const { restaurants, selected, selectedKey, select } = useMenuRestaurant();
  const picker = restaurants.length > 1 && !!selected;
  if (!picker && !settings) return {};

  return {
    headerRight: () => (
      <View className="flex-row items-center gap-4">
        {picker ? <RestaurantButton /> : null}
        {settings ? <HeaderButton onPress={openSettings} /> : null}
      </View>
    ),
    unstable_headerRightItems: () => [
      ...(picker
        ? [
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
        : []),
      ...(settings ? getSettingsHeaderItems(openSettings) : []),
    ],
  };
};

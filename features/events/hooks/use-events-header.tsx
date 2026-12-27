import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';

import { getSettingsHeaderItems, HeaderButton } from '@/ui/header-button';
import { useColorScheme } from '@/utils/use-color-scheme';

const newEvent = () => {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  router.push('/new-event');
};
const openSettings = () => router.push('/modal');

/** Botões do cabeçalho dos eventos, na aba (com ajustes) e na tela empilhada. */
export const useEventsHeader = ({ settings }: { settings: boolean }) => {
  const { colors } = useColorScheme();
  const { t } = useTranslation();

  return {
    headerRight: () => (
      <View className="flex-row items-center gap-4">
        <Pressable accessibilityLabel={t('events.newEvent')} hitSlop={8} onPress={newEvent}>
          <Ionicons name="add" size={28} color={colors.primary} />
        </Pressable>
        {settings ? <HeaderButton onPress={openSettings} /> : null}
      </View>
    ),
    unstable_headerRightItems: () => [
      {
        type: 'button' as const,
        label: t('events.newEvent'),
        icon: { type: 'sfSymbol' as const, name: 'plus' as const },
        tintColor: colors.primary,
        onPress: newEvent,
        sharesBackground: false,
      },
      ...(settings ? getSettingsHeaderItems(openSettings) : []),
    ],
  };
};

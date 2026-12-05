import { useColorScheme } from '@/utils/use-color-scheme';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { memo, forwardRef, type ComponentRef } from 'react';
import { Platform, Pressable } from 'react-native';
import * as Haptics from 'expo-haptics';

import { i18n } from '@/utils/i18n';

export const HeaderButton = memo(
  forwardRef<ComponentRef<typeof Pressable>, { onPress?: () => void }>(({ onPress }, ref) => {
    const { colors } = useColorScheme();
    return (
      <Pressable
        ref={ref}
        onPressIn={() => {
          onPress?.();
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        }}>
        <FontAwesome
          name="gear"
          size={25}
          color={colors.grey2}
          style={{ marginRight: Platform.OS === 'android' ? 15 : 0 }}
        />
      </Pressable>
    );
  })
);

HeaderButton.displayName = 'HeaderButton';

export const getSettingsHeaderItems = (onPress: () => void) => [
  {
    type: 'button' as const,
    label: i18n.t('common.settings'),
    icon: { type: 'sfSymbol' as const, name: 'gearshape' as const },
    onPress: () => {
      onPress();
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    },
    sharesBackground: false,
  },
];

/**
 * Opções nativas compartilhadas pelos cabeçalhos das abas principais (Início, Agenda,
 * Comunidade, Eventos): barra fixa e alinhada na mesma posição em todas as abas.
 */
export function getTabHeaderOptions(colors: { background: string }) {
  return {
    headerShown: true,
    headerShadowVisible: false,
    title: '',
    headerStyle: { backgroundColor: colors.background },
  };
}

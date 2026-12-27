import { Pressable } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';

import { i18n } from '@/utils/i18n';

const goBack = () => router.back();

/**
 * Voltar para a primeira tela de uma pilha aberta por cima do modal de Configurações: ali o
 * sistema não põe o botão sozinho.
 */
export const getStackBackOptions = (colors: { foreground: string }) => ({
  headerLeft: () => (
    <Pressable
      onPress={goBack}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={i18n.t('common.back')}
      className="mr-8 active:opacity-60">
      <MaterialIcons name="arrow-back" size={24} color={colors.foreground} />
    </Pressable>
  ),
  unstable_headerLeftItems: () => [
    {
      type: 'button' as const,
      label: i18n.t('common.back'),
      icon: { type: 'sfSymbol' as const, name: 'chevron.left' as const },
      onPress: goBack,
    },
  ],
});

import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { getStackBackOptions } from '@/ui/modal-stack-back';
import { useStackAnimation } from '@/utils/reduce-motion';
import { useColorScheme } from '@/utils/use-color-scheme';

/**
 * Pilha própria: a tela abre por cima do modal de Configurações e, na pilha de fora, cada tela
 * viraria mais um modal sem botão de voltar.
 */
export default function CustomizeLayout() {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const animation = useStackAnimation('ios_from_right'); // for android

  return (
    <Stack screenOptions={{ animation }}>
      <Stack.Screen
        name="index"
        options={{ title: t('settings.customize'), ...getStackBackOptions(colors) }}
      />
      <Stack.Screen
        name="tabs"
        options={{ title: t('tabBar.title'), headerBackButtonDisplayMode: 'minimal' }}
      />
      <Stack.Screen
        name="[section]"
        options={{ title: '', headerBackButtonDisplayMode: 'minimal' }}
      />
    </Stack>
  );
}

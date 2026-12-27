import { Platform } from 'react-native';
import { Color } from 'expo-router';

import { useColorScheme } from '@/utils/use-color-scheme';

/** iOS 26 em diante: barra flutuante de vidro, com uma cápsula na aba aberta. */
export const HAS_GLASS_TAB_BAR =
  Platform.OS === 'ios' && Number.parseInt(String(Platform.Version), 10) >= 26;

/** Cores dos ícones da barra, usadas pela de verdade e pela prévia. */
export const useTabBarColors = () => {
  const { colors, isDarkColorScheme } = useColorScheme();
  const inactive = Platform.select({
    // No Android o grey4 da paleta Material é quase branco: ícones inativos
    // sumiam. Lá usamos um cinza médio com contraste e rótulos sempre visíveis.
    android: isDarkColorScheme ? colors.grey2 : colors.grey3,
    // A barra de vidro pinta os ícones da cor do texto ao abrir o app, mas não depois
    // que as abas mudam: com a mesma cor, os dois casos ficam iguais.
    default: HAS_GLASS_TAB_BAR ? colors.foreground : colors.grey4,
  });
  // No Android a marcação da aba aberta segue o papel de parede: a cor do ícone vem do
  // mesmo par, senão ele some nas paletas mais escuras.
  const paired =
    Platform.OS === 'android'
      ? (Color.android.dynamic.onSecondaryContainer as string | null)
      : null;
  return { inactive, selected: paired ?? colors.grey };
};

import { Platform, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';
import { useTranslation } from 'react-i18next';
import { Text } from '@/ui/text';
import { useIsOffline } from '@/utils/use-is-offline';

/**
 * Aviso discreto de "sem conexão" acima da tab bar, por cima de qualquer tela (inclusive
 * modais, via FullWindowOverlay no iOS). Não bloqueia toques: as telas continuam
 * mostrando o que já tinham, e as queries do Convex voltam sozinhas ao reconectar.
 */
export const OfflineNotice = () => {
  const offline = useIsOffline();
  const { bottom } = useSafeAreaInsets();
  const { t } = useTranslation();

  if (!offline) return null;

  const pill = (
    <View
      pointerEvents="none"
      // Acima da faixa dos toasts (bottom + 64) e da tab bar, sem cobrir títulos.
      style={{
        position: 'absolute',
        bottom: bottom + 116,
        left: 0,
        right: 0,
        alignItems: 'center',
      }}>
      <Animated.View
        entering={FadeInDown.duration(220)}
        exiting={FadeOutDown.duration(180)}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        className="bg-foreground/85 rounded-full px-3.5 py-1.5"
        style={{ borderCurve: 'continuous' }}>
        <Text className="text-[13px] font-medium text-background">{t('common.offlineNotice')}</Text>
      </Animated.View>
    </View>
  );

  return Platform.OS === 'ios' ? <FullWindowOverlay>{pill}</FullWindowOverlay> : pill;
};

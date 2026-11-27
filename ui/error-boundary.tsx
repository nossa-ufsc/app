import { useEffect } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, useColorScheme } from 'react-native';
import type { ErrorBoundaryProps } from 'expo-router';
import { router } from 'expo-router';
import { usePostHog } from 'posthog-react-native';
import { i18n } from '@/utils/i18n';
import { COLORS } from '@/theme/colors';

/**
 * Tela de erro das rotas (o `ErrorBoundary` que o expo-router procura em cada
 * arquivo de rota). Não depende de NativeWind nem de providers: precisa funcionar
 * mesmo quando o que quebrou foi o layout que os monta.
 *
 * Uso em uma rota: `export { ErrorBoundary } from '@/ui/error-boundary';`
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = COLORS[scheme];
  const posthog = usePostHogSafe();

  useEffect(() => {
    console.warn('[ErrorBoundary]', error);
    posthog?.capture('screen_error', { message: String(error?.message ?? error) });
  }, [error, posthog]);

  const canGoBack = router.canGoBack();

  return (
    <View accessibilityRole="alert" style={[styles.root, { backgroundColor: colors.background }]}>
      <Text style={[styles.title, { color: colors.foreground }]}>
        {i18n.t('common.errorTitle')}
      </Text>
      <Text style={[styles.subtitle, { color: colors.grey }]}>
        {i18n.t('common.screenErrorSubtitle')}
      </Text>
      <TouchableOpacity
        accessibilityRole="button"
        activeOpacity={0.8}
        onPress={retry}
        style={[styles.primary, { backgroundColor: colors.primary }]}>
        <Text style={styles.primaryLabel}>{i18n.t('common.retry')}</Text>
      </TouchableOpacity>
      {canGoBack ? (
        <TouchableOpacity
          accessibilityRole="button"
          activeOpacity={0.6}
          onPress={() => router.back()}
          hitSlop={8}
          style={styles.secondary}>
          <Text style={[styles.secondaryLabel, { color: colors.primary }]}>
            {i18n.t('common.back')}
          </Text>
        </TouchableOpacity>
      ) : null}
      {__DEV__ ? (
        <Text style={[styles.dev, { color: colors.grey }]} numberOfLines={6}>
          {String(error?.message ?? error)}
        </Text>
      ) : null}
    </View>
  );
}

// O boundary pode renderizar fora do PostHogProvider (erro no layout raiz).
const usePostHogSafe = () => {
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return usePostHog();
  } catch {
    return undefined;
  }
};

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  title: { fontSize: 20, fontWeight: '600', textAlign: 'center' },
  subtitle: { marginTop: 8, fontSize: 16, lineHeight: 22, textAlign: 'center' },
  primary: {
    marginTop: 24,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 12,
    borderCurve: 'continuous',
  },
  primaryLabel: { color: 'white', fontSize: 17, fontWeight: '600' },
  secondary: { marginTop: 14, paddingVertical: 6 },
  secondaryLabel: { fontSize: 16, fontWeight: '500' },
  dev: { marginTop: 24, fontSize: 12, textAlign: 'center' },
});

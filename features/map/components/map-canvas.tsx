import { forwardRef, memo } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Animated, StyleSheet } from 'react-native';

import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';

import CampusMap3D, { type CampusMap3DHandle, type CampusMap3DProps } from '../dom/campus-map-3d';
import { useMapReveal } from '../hooks/use-map-reveal';

// O mapa só re-renderiza quando alguma prop muda de verdade: cada render dele reenvia TODAS as
// props serializadas para a WebView. Por isso as props são pequenas e estáveis (useMemo/useCallback
// e primitivos) e os dados grandes vão pelo ref, ver `CampusMap3DHandle`.
const Map3D = memo(CampusMap3D);

const DOM_PROPS: CampusMap3DProps['dom'] = {
  style: { flex: 1, backgroundColor: 'transparent' },
  // react-native-webview em vez do @expo/dom-webview: o do Expo injeta props com uma chamada
  // assíncrona que rejeita sem tratamento quando a view nativa some (troca de aba/remontagem),
  // e o aviso vermelho "Unable to find the 'DomWebView' view" fica preso na tela
  useExpoDOMWebView: false,
  scrollEnabled: false,
  bounces: false,
  scalesPageToFit: false,
  overScrollMode: 'never',
  showsVerticalScrollIndicator: false,
  showsHorizontalScrollIndicator: false,
  contentInsetAdjustmentBehavior: 'never',
};

type MapCanvasProps = Omit<CampusMap3DProps, 'ref' | 'dom' | 'warmOnly'> & {
  ready: boolean;
  focused: boolean;
};

/** O mapa 3D em tela cheia, com spinner enquanto carrega e fade-in quando fica pronto. */
export const MapCanvas = forwardRef<CampusMap3DHandle, MapCanvasProps>(
  ({ ready, focused, ...mapProps }, ref) => {
    const { t } = useTranslation();
    const { colors } = useColorScheme();
    const { mapOpacity, loaderOpacity, loaderGone } = useMapReveal(ready, focused);
    return (
      <>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: mapOpacity }]}>
          <Map3D {...mapProps} ref={ref} dom={DOM_PROPS} />
        </Animated.View>
        {!loaderGone ? (
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { opacity: loaderOpacity }]}
            className="items-center justify-center">
            <ActivityIndicator color={colors.grey2} />
            <Text variant="footnote" className="mt-2 text-muted-foreground">
              {t('map.loading')}
            </Text>
          </Animated.View>
        ) : null}
      </>
    );
  }
);
MapCanvas.displayName = 'MapCanvas';

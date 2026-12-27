import { Platform, StyleSheet, View } from 'react-native';
import { Color } from 'expo-router';
import { useTranslation } from 'react-i18next';
import Animated, { Easing, LinearTransition } from 'react-native-reanimated';

import type { AppTab } from '@/types';
import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';
import { HAS_GLASS_TAB_BAR, useTabBarColors } from '../hooks/use-tab-bar-colors';
import { TAB_LABELS } from '../utils/tabs';
import { TabIcon } from './tab-icon';

const EASE = Easing.bezier(0.22, 1, 0.36, 1);
const move = LinearTransition.duration(260).easing(EASE);

type PreviewProps = {
  tabs: AppTab[];
  mainTab: AppTab;
  /** Só onde a pessoa mexe nas abas: fora da tela a animação pode não rodar. */
  animated?: boolean;
};

/**
 * Como a barra vai ficar, com a aba principal aberta. Imita a do sistema, que não dá para
 * desenhar aqui: a de verdade só muda ao sair da tela.
 */
export const TabBarPreview = (props: PreviewProps) => (
  // Quem usa leitor de tela tem as listas e botões em volta.
  <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    {Platform.OS === 'android' ? <MaterialBar {...props} /> : <AppleBar {...props} />}
  </View>
);

/** Medidas da barra flutuante do iOS 26: com poucas abas ela encolhe em vez de esticar. */
const GLASS_WIDTH: Record<number, number> = { 2: 188, 3: 299 };
/** Quanto a cápsula passa do espaço da aba, somando os dois lados. */
const GLASS_OVERLAP: Record<number, number> = { 2: 7, 3: 8, 4: 19, 5: 5 };
const GLASS_INSET = 4;

const AppleBar = ({ tabs, mainTab, animated }: PreviewProps) => {
  const { t } = useTranslation();
  const { colors, isDarkColorScheme } = useColorScheme();
  const { inactive, selected } = useTabBarColors();
  const overlap = (GLASS_OVERLAP[tabs.length] ?? 0) / 2;

  return (
    <Animated.View
      layout={animated ? move : undefined}
      className="h-[62px] w-full flex-row self-center bg-card"
      style={
        HAS_GLASS_TAB_BAR
          ? {
              maxWidth: GLASS_WIDTH[tabs.length] ?? 380,
              borderRadius: 31,
              paddingHorizontal: GLASS_INSET + overlap,
              shadowColor: '#000',
              shadowOpacity: isDarkColorScheme ? 0 : 0.08,
              shadowRadius: 16,
              shadowOffset: { width: 0, height: 6 },
              borderWidth: isDarkColorScheme ? StyleSheet.hairlineWidth : 0,
              borderColor: colors.grey4,
            }
          : { borderRadius: 12, borderCurve: 'continuous' }
      }>
      {tabs.map((tab) => {
        const open = tab === mainTab;
        const color = open ? selected : inactive;
        return (
          <Animated.View
            key={tab}
            layout={animated ? move : undefined}
            className="flex-1 items-center pt-2.5">
            {open && HAS_GLASS_TAB_BAR ? (
              <View
                className="absolute rounded-full"
                style={{
                  top: GLASS_INSET,
                  bottom: GLASS_INSET,
                  left: -overlap,
                  right: -overlap,
                  backgroundColor: isDarkColorScheme ? colors.grey4 : colors.grey5,
                }}
              />
            ) : null}
            <TabIcon tab={tab} size={23} color={color} selected={open} />
            <Text
              className="text-[10px] leading-3 font-medium"
              style={{ color: open || HAS_GLASS_TAB_BAR ? color : colors.grey }}
              numberOfLines={1}
              allowFontScaling={false}>
              {t(TAB_LABELS[tab])}
            </Text>
          </Animated.View>
        );
      })}
    </Animated.View>
  );
};

const MaterialBar = ({ tabs, mainTab, animated }: PreviewProps) => {
  const { t } = useTranslation();
  const { inactive, selected } = useTabBarColors();
  const material = Color.android.dynamic;

  return (
    <View
      className="h-20 flex-row overflow-hidden rounded-xl"
      style={{ backgroundColor: material.surfaceContainer }}>
      {tabs.map((tab) => {
        const open = tab === mainTab;
        return (
          <Animated.View
            key={tab}
            layout={animated ? move : undefined}
            className="flex-1 items-center pt-3">
            <View className="h-8 w-16 items-center justify-center">
              {/* Montada só na aba aberta: pintar o fundo depois deixa os cantos retos no Android. */}
              {open ? (
                <View
                  className="absolute inset-0 rounded-full"
                  style={{ backgroundColor: material.secondaryContainer }}
                />
              ) : null}
              <TabIcon tab={tab} size={24} color={open ? selected : inactive} />
            </View>
            <Text
              className="mt-1 text-[12px] leading-4 font-normal tracking-wide"
              style={{ color: open ? material.onSurface : material.onSurfaceVariant }}
              numberOfLines={1}
              maxFontSizeMultiplier={1.1}>
              {t(TAB_LABELS[tab])}
            </Text>
          </Animated.View>
        );
      })}
    </View>
  );
};

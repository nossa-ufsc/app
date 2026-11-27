import { ActivityIndicator, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

import { Text } from '@/ui/text';
import { useBrand } from '@/theme/brand';
import { cn } from '@/utils/cn';
import { i18n } from '@/utils/i18n';

export const PrimaryAction = ({
  label,
  onPress,
  disabled,
  isLoading,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  isLoading?: boolean;
}) => {
  const brand = useBrand();
  const isDisabled = !!disabled || !!isLoading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: !!isLoading }}
      disabled={isDisabled}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      style={{ backgroundColor: brand.fill }}
      className={cn(
        'h-12 items-center justify-center rounded-xl active:opacity-85',
        disabled && !isLoading && 'opacity-40'
      )}>
      <Text
        className={cn('text-[17px] font-semibold text-white', isLoading && 'opacity-0')}
        maxFontSizeMultiplier={1.25}
        accessibilityElementsHidden={!!isLoading}
        importantForAccessibility={isLoading ? 'no-hide-descendants' : 'auto'}>
        {label}
      </Text>
      {isLoading ? (
        <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
          <ActivityIndicator
            size="small"
            color="#FFFFFF"
            accessibilityLabel={i18n.t('common.loading')}
          />
        </View>
      ) : null}
    </Pressable>
  );
};

/** Largura máxima do conteúdo do onboarding (no iPad vira uma coluna centralizada). */
export const ONBOARDING_MAX_WIDTH = 480;

/**
 * Rodapé fixo das telas do onboarding: o botão fica sempre no mesmo lugar,
 * colado na área segura de baixo (acima do indicador de início no iPhone,
 * com respiro de 16 onde não há inset).
 */
export const OnboardingFooter = ({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) => {
  const insets = useSafeAreaInsets();
  return (
    <View className="px-6 pt-3" style={{ paddingBottom: Math.max(insets.bottom, 16) }}>
      <View
        className={cn('w-full self-center', className)}
        style={{ maxWidth: ONBOARDING_MAX_WIDTH }}>
        {children}
      </View>
    </View>
  );
};

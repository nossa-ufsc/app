import React from 'react';
import { ActivityIndicator, Platform, Pressable, View } from 'react-native';
import { Text } from '@/ui/text';
import { cn } from '@/utils/cn';
import { useColorScheme } from '@/utils/use-color-scheme';
import { i18n } from '@/utils/i18n';

export const HeaderTextButton = ({
  label,
  onPress,
  disabled,
  destructive,
  isLoading,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  destructive?: boolean;
  isLoading?: boolean;
}) => {
  const { colors } = useColorScheme();
  const isDisabled = !!disabled || !!isLoading;

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: !!isLoading }}
      // No Android o título fica alinhado à esquerda, colado no botão da esquerda
      // ("CancelarNovo evento"); o respiro separa os dois.
      style={Platform.OS === 'android' ? { marginHorizontal: 12 } : undefined}>
      {/* Mantém o rótulo no layout (invisível) durante o loading para o botão não encolher nem deslocar. */}
      <Text
        className={cn(
          'text-[17px]',
          destructive ? 'text-[#FF3B30]' : 'font-semibold text-primary',
          disabled && !isLoading && 'opacity-40',
          isLoading && 'opacity-0'
        )}
        accessibilityElementsHidden={!!isLoading}
        importantForAccessibility={isLoading ? 'no-hide-descendants' : 'auto'}>
        {label}
      </Text>
      {isLoading ? (
        <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
          <ActivityIndicator
            size="small"
            color={destructive ? '#FF3B30' : colors.primary}
            accessibilityLabel={i18n.t('common.loading')}
          />
        </View>
      ) : null}
    </Pressable>
  );
};

export const plainHeaderItem = (element: React.ReactElement) => [
  { type: 'custom' as const, element, hidesSharedBackground: true },
];

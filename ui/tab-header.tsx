import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { withUniwind } from 'uniwind';

import { Text } from '@/ui/text';
import { cn } from '@/utils/cn';
import { useColorScheme } from '@/utils/use-color-scheme';

const StyledSafeAreaView = withUniwind(SafeAreaView);

/**
 * Cabeçalho das abas principais. O título fica na mesma posição em todas as abas, então
 * trocar de aba não faz ele pular de lugar. Só a Início tem subtítulo; sem ele, as ações
 * ficam centradas na linha do título.
 */
export const TabHeader = ({
  title,
  subtitle,
  right,
  className,
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  className?: string;
}) => (
  <View className={cn('flex-row items-center justify-between gap-4 px-5 pt-2', className)}>
    <View className="flex-1">
      <Text
        numberOfLines={1}
        className="text-[26px] leading-[32px] font-semibold"
        style={{ letterSpacing: -0.5 }}>
        {title}
      </Text>
      {subtitle ? (
        <Text numberOfLines={1} className="mt-0.5 text-[15px] leading-5 text-muted-foreground">
          {subtitle}
        </Text>
      ) : null}
    </View>
    {/* Sem subtítulo, a linha tem a altura do título (32): as ações não a esticam, e o
        título fica exatamente onde está na Início. */}
    {right ? (
      <View className={cn('flex-row items-center gap-1', !subtitle && 'h-8')}>{right}</View>
    ) : null}
  </View>
);

/** Ícone de ação do cabeçalho: alvo de 36 pt, igual ao avatar da Início. */
export const TabHeaderAction = ({
  icon,
  label,
  onPress,
  size = 23,
}: {
  icon: ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  size?: number;
}) => {
  const { colors } = useColorScheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      onPress={onPress}
      className="h-9 w-9 items-center justify-center active:opacity-50">
      <Ionicons name={icon} size={size} color={colors.foreground} />
    </Pressable>
  );
};

export const SettingsAction = () => {
  const { t } = useTranslation();
  return (
    <TabHeaderAction
      icon="settings-outline"
      label={t('common.settings')}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        router.push('/modal');
      }}
    />
  );
};

/** Tela de aba sem header nativo: área segura no topo e o `TabHeader` fixo acima do conteúdo. */
export const TabScreen = ({ header, children }: { header: ReactNode; children: ReactNode }) => (
  <StyledSafeAreaView edges={['top', 'left', 'right']} className="flex-1 bg-background">
    {header}
    <View className="flex-1">{children}</View>
  </StyledSafeAreaView>
);

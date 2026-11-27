import { Pressable, Text as RNText, View } from 'react-native';
import * as Haptics from 'expo-haptics';

import { Text } from '@/ui/text';
import { useBrand } from '@/theme/brand';
import { cn } from '@/utils/cn';

/**
 * Cabeçalho de seção: nome em semibold e, ao lado, um qualificador em cinza
 * que diz algo concreto ("08:20–16:00", "almoço", "limite de 25%"). Mesmo
 * tamanho para os dois, a hierarquia vem da cor; a ação fica em azul à direita.
 */
export const SectionHeader = ({
  title,
  detail,
  badge,
  action,
  onAction,
  className,
}: {
  title: string;
  detail?: string | null;
  badge?: React.ReactNode;
  action?: string;
  onAction?: () => void;
  className?: string;
}) => {
  const brand = useBrand();
  return (
    <View className={cn('mb-3 flex-row items-center justify-between gap-3', className)}>
      <View className="flex-1 flex-row items-center gap-2">
        <RNText
          className="shrink text-[17px] font-semibold leading-[22px] text-foreground"
          numberOfLines={1}>
          {title}
          {detail ? (
            <RNText className="font-normal text-muted-foreground">{`  ${detail}`}</RNText>
          ) : null}
        </RNText>
        {badge}
      </View>
      {action && onAction ? (
        <Pressable
          hitSlop={12}
          onPress={() => {
            Haptics.selectionAsync();
            onAction();
          }}
          className="active:opacity-60">
          <Text className="text-[15px] leading-[22px]" style={{ color: brand.ink }}>
            {action}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
};

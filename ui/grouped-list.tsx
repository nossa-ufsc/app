import { Children, Fragment, isValidElement } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useBrand } from '@/theme/brand';
import { cn } from '@/utils/cn';

/** Lista agrupada no estilo Ajustes do iOS: cartão arredondado, separadores finos. */
export const Group = ({ children, footer }: { children: React.ReactNode; footer?: string }) => {
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View>
      <View className="overflow-hidden rounded-xl bg-card" style={{ borderCurve: 'continuous' }}>
        {rows.map((row, index) => (
          <Fragment key={row.key ?? index}>
            {index > 0 ? <View className="ml-4 h-px bg-border" /> : null}
            {row}
          </Fragment>
        ))}
      </View>
      {footer ? (
        <Text className="mt-2 px-4 text-[13px] leading-[18px] text-muted-foreground">{footer}</Text>
      ) : null}
    </View>
  );
};

export const Row = ({
  title,
  subtitle,
  value,
  onPress,
  chevron,
  tint,
  leading,
  accessory,
  children,
}: {
  title?: string;
  subtitle?: string | null;
  value?: string | null;
  onPress?: () => void;
  chevron?: boolean;
  /** Título em azul, para linhas que são uma ação ("Ver todos"). */
  tint?: boolean;
  /** Ícone ou elemento antes do título. */
  leading?: React.ReactNode;
  accessory?: React.ReactNode;
  children?: React.ReactNode;
}) => {
  const { colors } = useColorScheme();
  const brand = useBrand();
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      className="min-h-11 flex-row items-center gap-3 px-4 py-3 active:bg-foreground/5">
      {leading}
      <View className="flex-1">
        {title ? (
          <Text
            className="text-[17px] leading-[22px]"
            style={tint ? { color: brand.ink } : undefined}
            numberOfLines={2}>
            {title}
          </Text>
        ) : null}
        {subtitle ? (
          // sem título a linha é só um recado (lista vazia): quebra em quantas linhas precisar
          <Text
            className="mt-0.5 text-[15px] leading-5 text-muted-foreground"
            numberOfLines={title ? 1 : undefined}>
            {subtitle}
          </Text>
        ) : null}
        {children}
      </View>
      {value ? (
        <Text
          className="text-[15px] text-muted-foreground"
          style={{ fontVariant: ['tabular-nums'] }}>
          {value}
        </Text>
      ) : null}
      {accessory}
      {chevron ? <Ionicons name="chevron-forward" size={16} color={colors.grey3} /> : null}
    </Pressable>
  );
};

/**
 * Para listas longas (FlatList) no mesmo estilo agrupado: cada item recebe o
 * fundo do cartão e só o primeiro/último arredondam; o separador fica entre eles.
 */
export const groupedItemClass = (index: number, count: number) =>
  cn('bg-card', index === 0 && 'rounded-t-xl', index === count - 1 && 'rounded-b-xl');

/** Variante por flags booleanas: só o último item anterior muda de props ao paginar. */
export const groupedEdgeClass = (isFirst: boolean, isLast: boolean) =>
  cn('bg-card', isFirst && 'rounded-t-xl', isLast && 'rounded-b-xl');

export const GroupSeparator = () => (
  <View className="bg-card">
    <View className="ml-4 h-px bg-border" />
  </View>
);

/** Rótulo acima de um grupo, no estilo do iOS, com uma ação opcional à direita. */
export const GroupLabel = ({
  title,
  action,
  onAction,
  actionColor,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
  actionColor?: string;
}) => {
  const brand = useBrand();
  return (
    <View className="mb-1.5 flex-row items-baseline justify-between px-4">
      <Text className="text-[13px] text-muted-foreground uppercase">{title}</Text>
      {action && onAction ? (
        <Pressable hitSlop={10} onPress={onAction} className="active:opacity-50">
          <Text className="text-[13px]" style={{ color: actionColor ?? brand.ink }}>
            {action}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
};

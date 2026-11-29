// Peças visuais do card do mapa: tipografia, botões, grupo cinza e chip de linha.
// Mesma linguagem da POC aprovada — fundo neutro, azul do logo como único acento.

import { Ionicons } from '@expo/vector-icons';
import { Pressable, View, type PressableProps, type ViewStyle } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useBrand } from '@/theme/brand';
import { Text } from '@/ui/text';
import { cn } from '@/utils/cn';
import { useColorScheme } from '@/utils/use-color-scheme';

export const tabular = { fontVariant: ['tabular-nums'] as const };

export const Eyebrow = ({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) => (
  <Text variant="footnote" className={cn('font-semibold text-muted-foreground', className)}>
    {children}
  </Text>
);

export const CardTitle = ({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) => (
  <Text className={cn('mt-0.5 text-[20px] leading-7 font-bold tracking-tight', className)}>
    {children}
  </Text>
);

export const Muted = ({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) => (
  <Text variant="subhead" className={cn('text-muted-foreground', className)}>
    {children}
  </Text>
);

export const CloseButton = ({ onPress }: { onPress: () => void }) => {
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('common.close')}
      hitSlop={10}
      onPress={onPress}
      className="h-[30px] w-[30px] items-center justify-center rounded-full"
      style={{ backgroundColor: colors.grey5 }}>
      <Ionicons name="close" size={16} color={colors.grey} />
    </Pressable>
  );
};

export const ActionButton = ({
  title,
  tone = 'primary',
  icon,
  className,
  ...props
}: PressableProps & {
  title: string;
  tone?: 'primary' | 'tonal';
  icon?: keyof typeof Ionicons.glyphMap;
  className?: string;
}) => {
  const brand = useBrand();
  const fg = tone === 'primary' ? '#FFFFFF' : brand.ink;
  return (
    <Pressable
      accessibilityRole="button"
      className={cn(
        'h-11 flex-1 flex-row items-center justify-center gap-1.5 rounded-xl active:opacity-80',
        className
      )}
      style={{ backgroundColor: tone === 'primary' ? brand.fill : brand.tint }}
      {...props}>
      {icon ? <Ionicons name={icon} size={16} color={fg} /> : null}
      <Text className="text-[15px] font-semibold" style={{ color: fg }}>
        {title}
      </Text>
    </Pressable>
  );
};

/** Bloco cinza com linhas separadas por fio, como os grupos do iOS. */
export const Group = ({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) => {
  const { colors } = useColorScheme();
  return (
    <View
      className={cn('mt-3 overflow-hidden rounded-xl', className)}
      style={{ backgroundColor: colors.grey6 }}>
      {children}
    </View>
  );
};

export const GroupRow = ({
  children,
  first,
  onPress,
  className,
  style,
}: {
  children: React.ReactNode;
  first?: boolean;
  onPress?: () => void;
  className?: string;
  style?: ViewStyle;
}) => {
  const { colors } = useColorScheme();
  const content = (
    <View
      className={cn('flex-row items-center gap-2.5 px-3.5 py-2.5', className)}
      style={[first ? undefined : { borderTopWidth: 0.5, borderTopColor: colors.grey4 }, style]}>
      {children}
    </View>
  );
  return onPress ? (
    <Pressable onPress={onPress} className="active:opacity-60">
      {content}
    </Pressable>
  ) : (
    content
  );
};

export const LineChip = ({
  code,
  size = 'md',
  muted,
  onPress,
}: {
  code: string;
  size?: 'sm' | 'md';
  muted?: boolean;
  onPress?: () => void;
}) => {
  const brand = useBrand();
  const { colorScheme } = useColorScheme();
  const solidText = colorScheme === 'dark' ? '#0B0D10' : '#FFFFFF';
  const chip = (
    <View
      className={cn(
        'items-center justify-center',
        size === 'sm' ? 'h-[18px] rounded-[5px] px-[5px]' : 'h-6 min-w-[38px] rounded-md px-1.5'
      )}
      style={{ backgroundColor: muted ? brand.tint : brand.ink }}>
      <Text
        className={cn('font-bold', size === 'sm' ? 'text-[11px]' : 'text-[13px]')}
        style={[tabular, { color: muted ? brand.ink : solidText }]}>
        {code}
      </Text>
    </View>
  );
  return onPress ? (
    <Pressable hitSlop={4} onPress={onPress} className="active:opacity-70">
      {chip}
    </Pressable>
  ) : (
    chip
  );
};

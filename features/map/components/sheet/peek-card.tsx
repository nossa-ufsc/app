import { Ionicons } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';

import { useBrand } from '@/theme/brand';
import { Text } from '@/ui/text';

import { CloseButton, Eyebrow } from './card-ui';

/** Card recolhido: uma linha de resumo; tocar abre de novo. */
export const PeekCard = ({
  eyebrow,
  title,
  detail,
  onExpand,
  onClose,
}: {
  eyebrow: string;
  title: string;
  detail?: string | null;
  onExpand: () => void;
  onClose?: () => void;
}) => {
  const brand = useBrand();
  return (
    <View className="flex-row items-center gap-3">
      <Pressable
        accessibilityRole="button"
        onPress={onExpand}
        className="min-w-0 flex-1 active:opacity-60">
        <Eyebrow>{eyebrow}</Eyebrow>
        <Text numberOfLines={1} className="mt-0.5 text-[17px] font-semibold">
          {title}
        </Text>
        {detail ? (
          <Text numberOfLines={1} variant="subhead" className="text-muted-foreground">
            {detail}
          </Text>
        ) : null}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        onPress={onExpand}
        hitSlop={10}
        className="active:opacity-60">
        <Ionicons name="chevron-up" size={18} color={brand.ink} />
      </Pressable>
      {onClose ? <CloseButton onPress={onClose} /> : null}
    </View>
  );
};

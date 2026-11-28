import { Pressable, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { Text } from '@/ui/text';
import { useBrand } from '@/theme/brand';
import { openExternalUrl } from '@/utils/open-external-url';

interface MenuSourceFooterProps {
  sourceUrl?: string;
}

export const MenuSourceFooter = ({ sourceUrl }: MenuSourceFooterProps) => {
  const { t } = useTranslation();
  const brand = useBrand();
  if (!sourceUrl) return null;

  return (
    <View className="items-center px-4">
      <Pressable
        accessibilityRole="link"
        hitSlop={8}
        onPress={() => {
          Haptics.selectionAsync();
          openExternalUrl(sourceUrl);
        }}
        className="active:opacity-60">
        <Text className="text-[13px]" style={{ color: brand.ink }}>
          {t('menu.openSource')}
        </Text>
      </Pressable>
    </View>
  );
};

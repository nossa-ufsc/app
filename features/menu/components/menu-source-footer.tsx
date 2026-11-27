import { Pressable, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { Text } from '@/ui/text';
import { useBrand } from '@/theme/brand';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { openExternalUrl } from '@/utils/open-external-url';

interface MenuSourceFooterProps {
  sourceUrl?: string;
  updatedAt?: string;
}

export const MenuSourceFooter = ({ sourceUrl, updatedAt }: MenuSourceFooterProps) => {
  const { t } = useTranslation();
  const brand = useBrand();
  if (!sourceUrl && !updatedAt) return null;

  const updated = updatedAt ? new Date(updatedAt) : null;
  const updatedLabel =
    updated && !isNaN(updated.getTime())
      ? updated.toLocaleString(getDateLocale(), {
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        })
      : null;

  return (
    <View className="items-center gap-1 px-4">
      {updatedLabel ? (
        <Text className="text-center text-[13px] text-muted-foreground">
          {t('menu.updatedAt', { date: updatedLabel })}
        </Text>
      ) : null}
      {sourceUrl ? (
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
      ) : null}
    </View>
  );
};

import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { useBrand } from '@/theme/brand';
import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';

import type { MapFilter } from '../../types';
import { floatingShadow as shadow } from './floating-shadow';

/** Filtro: por padrão mostra tudo; tocar num chip mostra só aquilo; tocar de novo volta a tudo. */
export const FilterChips = ({
  value,
  onChange,
  unitLabel,
  onPressUnit,
}: {
  value: MapFilter;
  onChange: (f: MapFilter) => void;
  unitLabel?: string;
  onPressUnit?: () => void;
}) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  const chips: [Exclude<MapFilter, 'all'>, string][] = [
    ['centro', t('map.filters.centers')],
    ['servico', t('map.filters.services')],
    ['stop', t('map.filters.bus')],
  ];
  return (
    <View className="flex-row gap-1.5">
      {chips.map(([key, label]) => {
        const on = value === key;
        return (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => {
              Haptics.selectionAsync();
              onChange(on ? 'all' : key);
            }}
            className="h-[30px] justify-center rounded-full px-3"
            style={[shadow, { backgroundColor: on ? brand.fill : colors.card }]}>
            <Text
              className="text-[13px] font-medium"
              style={{ color: on ? '#FFFFFF' : colors.foreground }}>
              {label}
            </Text>
          </Pressable>
        );
      })}
      {unitLabel ? (
        <Pressable
          accessibilityRole="button"
          onPress={onPressUnit}
          className="ml-auto h-[30px] flex-row items-center gap-1 rounded-full px-3"
          style={[shadow, { backgroundColor: colors.card }]}>
          <Text numberOfLines={1} className="max-w-[120px] text-[13px] font-medium">
            {unitLabel}
          </Text>
          <Ionicons name="chevron-down" size={12} color={colors.grey2} />
        </Pressable>
      ) : null}
    </View>
  );
};

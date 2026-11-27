import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { forwardRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { useBrand } from '@/theme/brand';
import { Slider } from '@/ui/slider';
import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';

import type { MapFilter } from '../types';

const shadow = {
  shadowColor: '#000',
  shadowOpacity: 0.08,
  shadowRadius: 4,
  shadowOffset: { width: 0, height: 1 },
  elevation: 2,
} as const;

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

export type SearchFieldRef = React.ComponentRef<typeof TextInput>;

export const SearchField = forwardRef<
  SearchFieldRef,
  {
    value: string;
    onChangeText: (s: string) => void;
    placeholder: string;
    onFocus: () => void;
    onClear: () => void;
  }
>(({ value, onChangeText, placeholder, onFocus, onClear }, ref) => {
  const { colors } = useColorScheme();
  return (
    <View
      className="h-10 flex-row items-center gap-2 rounded-xl px-3"
      style={[shadow, { backgroundColor: colors.card }]}>
      <Ionicons name="search" size={16} color={colors.grey2} />
      <TextInput
        ref={ref}
        value={value}
        onChangeText={onChangeText}
        onFocus={onFocus}
        placeholder={placeholder}
        placeholderTextColor={colors.grey2}
        returnKeyType="search"
        autoCorrect={false}
        clearButtonMode="never"
        className="flex-1 text-[16px]"
        style={{ color: colors.foreground, paddingVertical: 0 }}
      />
      {value ? (
        <Pressable hitSlop={8} onPress={onClear}>
          <Ionicons name="close-circle" size={17} color={colors.grey2} />
        </Pressable>
      ) : null}
    </View>
  );
});
SearchField.displayName = 'SearchField';

export const MapControls = ({
  flat,
  onTilt,
  heading,
  onHeadingChange,
  onNorth,
  onLocate,
  locateEnabled,
}: {
  flat: boolean;
  onTilt: () => void;
  /** Rumo da câmera em rad (0 = norte, entre -π e π). */
  heading: number;
  onHeadingChange: (azimuth: number) => void;
  onNorth: () => void;
  onLocate: () => void;
  locateEnabled: boolean;
}) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const [open, setOpen] = useState(false);
  const sep = { borderTopWidth: 0.5, borderTopColor: colors.grey4 };
  const btn = 'h-10 w-10 items-center justify-center active:opacity-60';
  return (
    <View>
      <View
        className="overflow-hidden rounded-[10px]"
        style={[shadow, { backgroundColor: colors.card }]}>
        <Pressable accessibilityRole="button" onPress={onTilt} className={btn}>
          <Text className="text-[13px] font-semibold" style={{ color: colors.grey2 }}>
            {flat ? t('map.controls.tilted') : t('map.controls.flat')}
          </Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onNorth} className={btn} style={sep}>
          <Text className="text-[13px] font-semibold" style={{ color: colors.grey2 }}>
            {t('map.controls.north')}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('map.controls.locate')}
          onPress={onLocate}
          disabled={!locateEnabled}
          className={btn}
          style={[sep, { opacity: locateEnabled ? 1 : 0.4 }]}>
          <Ionicons name="navigate" size={15} color={colors.grey2} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('map.controls.rotate')}
          accessibilityState={{ expanded: open }}
          onPress={() => {
            Haptics.selectionAsync();
            setOpen((o) => !o);
          }}
          className={btn}
          style={[sep, open ? { backgroundColor: colors.primary } : null]}>
          <MaterialCommunityIcons
            name="rotate-3d-variant"
            size={19}
            color={open ? '#fff' : colors.grey2}
          />
        </Pressable>
      </View>

      {open ? (
        <Animated.View
          entering={FadeIn.duration(140)}
          exiting={FadeOut.duration(100)}
          className="absolute right-12 bottom-0 h-10 justify-center rounded-[10px] px-3"
          style={[shadow, { backgroundColor: colors.card }]}>
          <Slider
            accessibilityLabel={t('map.controls.rotate')}
            style={{ width: 180 }}
            minimumValue={-Math.PI}
            maximumValue={Math.PI}
            value={heading}
            onValueChange={onHeadingChange}
            minimumTrackTintColor={colors.grey4}
            maximumTrackTintColor={colors.grey4}
          />
        </Animated.View>
      ) : null}
    </View>
  );
};

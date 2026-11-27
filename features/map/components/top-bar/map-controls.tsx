import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { Slider } from '@/ui/slider';
import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';

import { floatingShadow as shadow } from './floating-shadow';

/** Botões de câmera à direita: inclinar, norte, localizar e girar (abre o slider). */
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

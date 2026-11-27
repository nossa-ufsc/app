import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { Platform, View } from 'react-native';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useCalendarState } from '@/features/calendar/hooks/use-calendar-state';
import { MapPrewarmer } from '@/features/map/components/map-prewarmer';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

export default function TabLayout() {
  const { colors, isDarkColorScheme } = useColorScheme();
  const { t } = useTranslation();
  const setCurrentDate = useCalendarState((state) => state.setCurrentDate);

  useFocusEffect(
    useCallback(() => {
      setCurrentDate(new Date());
    }, [setCurrentDate])
  );

  return (
    <View style={{ flex: 1 }}>
      <NativeTabs
        iconColor={{
          // No Android o grey4 da paleta Material é quase branco: ícones inativos
          // sumiam. Lá usamos um cinza médio com contraste e rótulos sempre visíveis.
          default:
            Platform.OS === 'android'
              ? isDarkColorScheme
                ? colors.grey2
                : colors.grey3
              : colors.grey4,
          selected: colors.grey,
        }}
        labelVisibilityMode="labeled">
        <NativeTabs.Trigger name="(home)">
          <NativeTabs.Trigger.Label>{t('tabs.home')}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon
            sf={{ default: 'house', selected: 'house.fill' }}
            src={<NativeTabs.Trigger.VectorIcon family={Ionicons} name="home" />}
          />
        </NativeTabs.Trigger>

        <NativeTabs.Trigger name="(calendar)">
          <NativeTabs.Trigger.Label>{t('tabs.calendar')}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon
            sf="calendar"
            src={<NativeTabs.Trigger.VectorIcon family={Ionicons} name="calendar" />}
          />
        </NativeTabs.Trigger>

        <NativeTabs.Trigger name="(map)">
          <NativeTabs.Trigger.Label>{t('tabs.map')}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon
            sf={{ default: 'map', selected: 'map.fill' }}
            src={<NativeTabs.Trigger.VectorIcon family={Ionicons} name="map" />}
          />
        </NativeTabs.Trigger>

        <NativeTabs.Trigger name="(community)">
          <NativeTabs.Trigger.Label>{t('tabs.community')}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon
            sf={{
              default: 'bubble.left.and.bubble.right',
              selected: 'bubble.left.and.bubble.right.fill',
            }}
            src={<NativeTabs.Trigger.VectorIcon family={Ionicons} name="chatbubbles" />}
          />
        </NativeTabs.Trigger>

        <NativeTabs.Trigger name="(events)">
          <NativeTabs.Trigger.Label>{t('tabs.events')}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon
            sf="mappin.and.ellipse"
            src={<NativeTabs.Trigger.VectorIcon family={Ionicons} name="location" />}
          />
        </NativeTabs.Trigger>
      </NativeTabs>
      <MapPrewarmer />
    </View>
  );
}

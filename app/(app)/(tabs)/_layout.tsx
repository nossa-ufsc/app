import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { View } from 'react-native';
import { useCalendarState } from '@/features/calendar/hooks/use-calendar-state';
import { MapPrewarmer } from '@/features/map/components/map-prewarmer';
import { useTabBar } from '@/features/tab-bar/hooks/use-tab-bar';
import { useTabBarColors } from '@/features/tab-bar/hooks/use-tab-bar-colors';
import { TAB_ICONS } from '@/features/tab-bar/utils/tab-icons';
import { TAB_LABELS, tabRouteName } from '@/features/tab-bar/utils/tabs';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

export default function TabLayout() {
  const iconColors = useTabBarColors();
  const { t } = useTranslation();
  const setCurrentDate = useCalendarState((state) => state.setCurrentDate);
  const tabs = useTabBar();

  useFocusEffect(
    useCallback(() => {
      setCurrentDate(new Date());
    }, [setCurrentDate])
  );

  return (
    <View style={{ flex: 1 }}>
      <NativeTabs
        // O voltar do Android é tratado em `useTabBar`.
        backBehavior="none"
        iconColor={{ default: iconColors.inactive, selected: iconColors.selected }}
        labelVisibilityMode="labeled">
        {tabs.map((tab) => (
          <NativeTabs.Trigger key={tab} name={tabRouteName(tab)}>
            <NativeTabs.Trigger.Label>{t(TAB_LABELS[tab])}</NativeTabs.Trigger.Label>
            <NativeTabs.Trigger.Icon
              sf={TAB_ICONS[tab].sf}
              src={
                <NativeTabs.Trigger.VectorIcon family={Ionicons} name={TAB_ICONS[tab].ionicon} />
              }
            />
          </NativeTabs.Trigger>
        ))}
      </NativeTabs>
      {tabs.includes('map') ? <MapPrewarmer /> : null}
    </View>
  );
}

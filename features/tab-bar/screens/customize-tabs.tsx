import { Platform, Pressable, ScrollView, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import Animated, { Easing, LinearTransition } from 'react-native-reanimated';

import type { AppTab } from '@/types';
import { useActionSheet } from '@/ui/action-sheet';
import { Container } from '@/ui/container';
import { Group, Row } from '@/ui/grouped-list';
import { SortableList, type SortableRowA11y } from '@/ui/sortable-list';
import { Text } from '@/ui/text';
import { useBrand } from '@/theme/brand';
import { cn } from '@/utils/cn';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { TabBarPreview } from '../components/tab-bar-preview';
import { TabIcon } from '../components/tab-icon';
import { useHoldTabBar, useSavedTabs } from '../hooks/use-tab-bar';
import {
  ALL_TABS,
  canAddTab,
  canRemoveTab,
  DEFAULT_TABS,
  FIXED_TAB,
  MIN_TABS,
  TAB_LABELS,
} from '../utils/tabs';

const ROW_ICON_SIZE = Platform.OS === 'ios' ? 17 : 20;
const move = LinearTransition.duration(220).easing(Easing.bezier(0.22, 1, 0.36, 1));

export const CustomizeTabsScreen = () => {
  useHoldTabBar();
  const { t } = useTranslation();
  const { show: showActionSheet } = useActionSheet();
  const { tabs, mainTab } = useSavedTabs();
  const setTabs = useEnvironmentStore((s) => s.setTabs);
  const setMainTab = useEnvironmentStore((s) => s.setMainTab);

  const available = ALL_TABS.filter((tab) => !tabs.includes(tab));
  const canAdd = canAddTab(tabs);
  const isDefault = mainTab === FIXED_TAB && tabs.join() === DEFAULT_TABS.join();

  const add = (tab: AppTab) => {
    Haptics.selectionAsync();
    setTabs([...tabs, tab]);
  };
  const remove = (tab: AppTab) => {
    Haptics.selectionAsync();
    setTabs(tabs.filter((other) => other !== tab));
    // Senão ela voltaria como principal se um dia voltasse para a barra.
    if (tab === mainTab) setMainTab(null);
  };
  const chooseMain = () =>
    showActionSheet({
      title: t('tabBar.main'),
      actions: tabs.map((tab) => ({
        label: t(TAB_LABELS[tab]),
        selected: tab === mainTab,
        onPress: () => setMainTab(tab),
      })),
    });
  const reset = () => {
    Haptics.selectionAsync();
    setTabs(null);
    setMainTab(null);
  };

  return (
    <Container>
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-7 px-4 pt-5 pb-10"
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="automatic">
        <TabBarPreview tabs={tabs} mainTab={mainTab} animated />

        <View>
          <Label>{t('tabBar.inBar')}</Label>
          <SortableList
            items={tabs}
            onReorder={setTabs}
            renderRow={(tab, a11y) => (
              <TabRow
                tab={tab}
                a11y={a11y}
                onRemove={canRemoveTab(tab, tabs) ? () => remove(tab) : undefined}
              />
            )}
          />
          <Footer>{t(tabs.length <= MIN_TABS ? 'tabBar.minimum' : 'tabBar.fixed')}</Footer>
        </View>

        <Animated.View layout={move}>
          <Label>{t('tabBar.available')}</Label>
          <View
            className="overflow-hidden rounded-xl bg-card"
            style={{ borderCurve: 'continuous' }}>
            {available.map((tab, index) => (
              <AvailableRow
                key={tab}
                tab={tab}
                first={index === 0}
                disabled={!canAdd}
                onAdd={() => add(tab)}
              />
            ))}
          </View>
          {canAdd ? null : <Footer>{t('tabBar.full')}</Footer>}
        </Animated.View>

        <Animated.View layout={move}>
          <Group>
            <Row
              title={t('tabBar.main')}
              value={t(TAB_LABELS[mainTab])}
              chevron
              onPress={chooseMain}
            />
          </Group>
        </Animated.View>

        {isDefault ? null : (
          <Animated.View layout={move}>
            <Group>
              <Row title={t('tabBar.reset')} tint onPress={reset} />
            </Group>
          </Animated.View>
        )}
      </ScrollView>
    </Container>
  );
};

const Label = ({ children }: { children: string }) => (
  <Text variant="footnote" className="mb-2 px-2 text-gray-500">
    {children}
  </Text>
);

const Footer = ({ children }: { children: string }) => (
  <Text className="mt-2 px-4 text-[13px] leading-[18px] text-muted-foreground">{children}</Text>
);

const TabRow = ({
  tab,
  a11y: { position, accessibilityActions, onAccessibilityAction },
  onRemove,
}: {
  tab: AppTab;
  a11y: SortableRowA11y;
  /** Ausente quando a aba não pode sair. */
  onRemove?: () => void;
}) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const label = t(TAB_LABELS[tab]);

  return (
    <View className="h-full flex-1 flex-row items-center">
      <View
        accessible
        accessibilityLabel={label}
        accessibilityValue={{ text: position }}
        accessibilityActions={accessibilityActions}
        onAccessibilityAction={onAccessibilityAction}
        className="h-full flex-1 flex-row items-center gap-3">
        <TabIcon tab={tab} size={ROW_ICON_SIZE} color={colors.grey} />
        <Text className="flex-1 text-[17px] leading-[22px]" numberOfLines={1}>
          {label}
        </Text>
      </View>
      {onRemove ? (
        <Pressable
          onPress={onRemove}
          accessibilityRole="button"
          accessibilityLabel={t('tabBar.remove', { tab: label })}
          className="h-full justify-center px-4 active:opacity-50">
          <Ionicons name="remove-circle-outline" size={22} color={colors.grey2} />
        </Pressable>
      ) : null}
    </View>
  );
};

const AvailableRow = ({
  tab,
  first,
  disabled,
  onAdd,
}: {
  tab: AppTab;
  first: boolean;
  disabled: boolean;
  onAdd: () => void;
}) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  const label = t(TAB_LABELS[tab]);

  return (
    <Pressable
      onPress={onAdd}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={t('tabBar.add', { tab: label })}
      accessibilityState={{ disabled }}
      className="active:bg-foreground/5">
      {first ? null : <View className="ml-4 h-px bg-border" />}
      <View className="min-h-[52px] flex-row items-center gap-3 px-4 py-2">
        <TabIcon tab={tab} size={ROW_ICON_SIZE} color={disabled ? colors.grey3 : colors.grey} />
        <Text
          className={cn('flex-1 text-[17px] leading-[22px]', disabled && 'text-muted-foreground')}
          numberOfLines={1}>
          {label}
        </Text>
        <Ionicons name="add-circle-outline" size={22} color={disabled ? colors.grey3 : brand.ink} />
      </View>
    </Pressable>
  );
};

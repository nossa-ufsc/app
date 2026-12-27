import { Pressable, ScrollView, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { SectionOrderList } from '@/features/home/components/section-order-list';
import { resolveHomeLayouts, resolveHomeSections } from '@/features/home/utils/home-sections';
import { TabBarPreview } from '@/features/tab-bar/components/tab-bar-preview';
import { useSavedTabs } from '@/features/tab-bar/hooks/use-tab-bar';
import { Container } from '@/ui/container';
import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';

/** Configurações > Personalizar: as seções da tela inicial e a entrada para a barra de abas. */
export const CustomizeScreen = () => {
  const { t } = useTranslation();
  const savedSections = useEnvironmentStore((s) => s.homeSections);
  const hidden = useEnvironmentStore((s) => s.hiddenHomeSections);
  const layouts = resolveHomeLayouts(useEnvironmentStore((s) => s.homeLayouts));
  const setHomeSections = useEnvironmentStore((s) => s.setHomeSections);

  return (
    <Container>
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-7 px-4 pt-5 pb-10"
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="automatic">
        <View>
          <Label>{t('homeCustomize.title')}</Label>
          <SectionOrderList
            sections={resolveHomeSections(savedSections)}
            hidden={hidden}
            layouts={layouts}
            onReorder={setHomeSections}
          />
        </View>
        <View>
          <Label>{t('tabBar.title')}</Label>
          <TabBarCard />
        </View>
      </ScrollView>
    </Container>
  );
};

const Label = ({ children }: { children: string }) => (
  <Text variant="footnote" className="mb-2 px-2 text-gray-500">
    {children}
  </Text>
);

/** A barra como está hoje; tocar em qualquer ponto abre a tela dela. */
const TabBarCard = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { tabs, mainTab } = useSavedTabs();

  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync();
        router.push('/customize/tabs');
      }}
      accessibilityRole="button"
      accessibilityLabel={`${t('tabBar.title')}, ${t('tabBar.edit')}`}
      className="gap-3 active:opacity-60">
      <TabBarPreview tabs={tabs} mainTab={mainTab} />
      <View
        className="min-h-[52px] flex-row items-center gap-3 rounded-xl bg-card px-4 py-2"
        style={{ borderCurve: 'continuous' }}>
        <Text className="flex-1 text-[17px] leading-[22px]">{t('tabBar.edit')}</Text>
        <Ionicons name="chevron-forward" size={16} color={colors.grey3} />
      </View>
    </Pressable>
  );
};

import { Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { useBrand } from '@/theme/brand';
import type { HomeSection } from '@/types';
import { EmptyState } from '@/ui/empty-state';
import { Text } from '@/ui/text';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { haptic, HomeScroll } from '../components/home-ui';
import { ClassesSection } from '../components/sections/classes-section';
import { CommunitySection } from '../components/sections/community-section';
import { EventsSection } from '../components/sections/events-section';
import { MenuSection } from '../components/sections/menu-section';
import { enterSection } from '../components/sections/motion';
import { useNow } from '../hooks/use-home-today';
import { resolveHomeLayouts, resolveHomeSections } from '../utils/home-sections';

/**
 * Home. Seções, ordem e layouts escolhidos em Configurações (padrão: aulas → RU → eventos →
 * comunidade). A cor vive em dois lugares só: as capas dos eventos (o momento rico da tela) e
 * a linha azul da aula em foco; o resto é neutro.
 */
export const HomeHub = () => {
  const now = useNow();
  const order = useEnvironmentStore((s) => s.homeSections);
  const hidden = useEnvironmentStore((s) => s.hiddenHomeSections);
  const layouts = resolveHomeLayouts(useEnvironmentStore((s) => s.homeLayouts));
  const sections = resolveHomeSections(order).filter((section) => !hidden.includes(section));

  const renderSection = (section: HomeSection) => {
    switch (section) {
      case 'classes':
        return <ClassesSection now={now} layout={layouts.classes} />;
      case 'menu':
        return <MenuSection now={now} layout={layouts.menu} />;
      case 'events':
        return <EventsSection layout={layouts.events} />;
      case 'community':
        return <CommunitySection layout={layouts.community} />;
    }
  };

  if (sections.length === 0) {
    return (
      <HomeScroll>
        <AllHidden />
      </HomeScroll>
    );
  }

  // O respiro é de cada seção (`mb-10`), não um gap: eventos e comunidade somem quando não têm
  // nada e, no topo, deixariam um vão. O `-mb-10` desconta o da última.
  return (
    <HomeScroll>
      <View className="mt-3 -mb-10">
        {sections.map((section, index) => (
          <Animated.View key={section} entering={enterSection(index)}>
            {renderSection(section)}
          </Animated.View>
        ))}
      </View>
    </HomeScroll>
  );
};

const AllHidden = () => {
  const { t } = useTranslation();
  const brand = useBrand();
  return (
    <EmptyState title={t('homeHub.allHidden')}>
      <Pressable
        accessibilityRole="button"
        hitSlop={12}
        onPress={() => {
          haptic();
          router.push('/customize');
        }}
        className="mt-3 active:opacity-60">
        <Text className="text-[17px]" style={{ color: brand.ink }}>
          {t('settings.customizeHome')}
        </Text>
      </Pressable>
    </EmptyState>
  );
};

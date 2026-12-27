import { Pressable, ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { useBrand } from '@/theme/brand';
import type { HomeSection } from '@/types';
import { Container } from '@/ui/container';
import { Text } from '@/ui/text';
import { Toggle } from '@/ui/toggle';
import { cn } from '@/utils/cn';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { haptic } from '../components/home-ui';
import { SectionPreview } from '../components/section-preview';
import {
  HOME_LAYOUTS,
  HOME_SECTION_LABELS,
  isHomeSection,
  resolveHomeLayouts,
} from '../utils/home-sections';

/** Uma seção da tela inicial: mostrar ou esconder e escolher o layout vendo a prévia de cada um. */
export const CustomizeSectionScreen = () => {
  const { section } = useLocalSearchParams<{ section: string }>();
  return isHomeSection(section) ? <SectionOptions section={section} /> : null;
};

const SectionOptions = ({ section }: { section: HomeSection }) => {
  const { t } = useTranslation();
  const visible = !useEnvironmentStore((s) => s.hiddenHomeSections).includes(section);
  const selected = resolveHomeLayouts(useEnvironmentStore((s) => s.homeLayouts))[section];
  const setHomeSectionHidden = useEnvironmentStore((s) => s.setHomeSectionHidden);
  const setHomeLayout = useEnvironmentStore((s) => s.setHomeLayout);

  return (
    <Container>
      <Stack.Screen options={{ title: t(HOME_SECTION_LABELS[section]) }} />
      <ScrollView
        className="flex-1"
        contentContainerClassName="px-4 pt-5 pb-10"
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="automatic">
        <View
          className="flex-row items-center gap-3 rounded-xl bg-card px-4 py-3"
          style={{ borderCurve: 'continuous' }}>
          <Text
            className="flex-1 text-[17px] leading-[22px]"
            // A chave já diz isso ao leitor de tela.
            accessible={false}
            importantForAccessibility="no">
            {t('homeCustomize.showOnHome')}
          </Text>
          <Toggle
            value={visible}
            onValueChange={(next) => setHomeSectionHidden(section, !next)}
            // O Switch do iOS vem com `alignSelf: 'flex-start'`.
            style={{ alignSelf: 'center' }}
            accessibilityLabel={t('homeCustomize.showOnHome')}
          />
        </View>
        <View accessibilityRole="radiogroup" className={cn('mt-7 gap-7', !visible && 'opacity-40')}>
          {HOME_LAYOUTS[section].map((layout) => (
            <LayoutOption
              key={layout}
              label={t(`homeCustomize.layouts.${section}.${layout}`)}
              selected={layout === selected}
              disabled={!visible}
              onPress={() => {
                haptic();
                setHomeLayout(section, layout);
              }}>
              <SectionPreview section={section} layout={layout} />
            </LayoutOption>
          ))}
        </View>
      </ScrollView>
    </Container>
  );
};

const LayoutOption = ({
  label,
  selected,
  disabled,
  onPress,
  children,
}: {
  label: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
  children: React.ReactNode;
}) => {
  const brand = useBrand();
  const { colors } = useColorScheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled }}
      className="active:opacity-70">
      <View
        className="overflow-hidden rounded-2xl py-5"
        style={{ borderCurve: 'continuous' }}
        // A prévia usa os componentes da tela inicial: aqui nenhum deles recebe toque ou foco.
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        {children}
        {/* Por cima, e não na borda da caixa: a troca de espessura não mexe no conteúdo. */}
        <View
          className={cn('absolute inset-0 rounded-2xl', !selected && 'border-border')}
          style={[
            { borderCurve: 'continuous', borderWidth: selected ? 2 : 1 },
            selected && { borderColor: brand.ink },
          ]}
        />
      </View>
      <View className="mt-2.5 flex-row items-center justify-center gap-1.5">
        <Ionicons
          name={selected ? 'checkmark-circle' : 'ellipse-outline'}
          size={20}
          color={selected ? brand.ink : colors.grey2}
        />
        <Text className={cn('text-[15px] leading-5', selected && 'font-medium')}>{label}</Text>
      </View>
    </Pressable>
  );
};

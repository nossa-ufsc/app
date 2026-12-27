import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

import type { HomeLayouts, HomeSection } from '@/types';
import { SortableList, type SortableRowA11y } from '@/ui/sortable-list';
import { Text } from '@/ui/text';
import { cn } from '@/utils/cn';
import { useColorScheme } from '@/utils/use-color-scheme';
import { HOME_SECTION_LABELS } from '../utils/home-sections';
import { haptic } from './home-ui';
import { useLargeText } from './sections/use-large-text';

/** Seções da tela inicial: arrastar pela alça muda a ordem, tocar abre as opções da seção. */
export const SectionOrderList = ({
  sections,
  hidden,
  layouts,
  onReorder,
}: {
  sections: HomeSection[];
  hidden: HomeSection[];
  layouts: HomeLayouts;
  onReorder: (sections: HomeSection[]) => void;
}) => {
  const { t } = useTranslation();
  return (
    <SortableList
      items={sections}
      onReorder={onReorder}
      renderRow={(section, a11y) => (
        <SectionRow
          section={section}
          value={
            hidden.includes(section)
              ? t('homeCustomize.hidden')
              : t(`homeCustomize.layouts.${section}.${layouts[section]}`)
          }
          visible={!hidden.includes(section)}
          a11y={a11y}
        />
      )}
    />
  );
};

const SectionRow = ({
  section,
  value,
  visible,
  a11y: { position, ...a11yActions },
}: {
  section: HomeSection;
  /** Layout atual, ou "Escondida". */
  value: string;
  visible: boolean;
  a11y: SortableRowA11y;
}) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const largeText = useLargeText();
  const label = t(HOME_SECTION_LABELS[section]);

  return (
    <Pressable
      onPress={() => {
        haptic();
        router.push({ pathname: '/customize/[section]', params: { section } });
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={{ text: `${value}, ${position}` }}
      {...a11yActions}
      className="h-full flex-1 flex-row items-center gap-1.5 pr-4 active:opacity-60">
      <View className={cn('flex-1', !largeText && 'flex-row items-center gap-3')}>
        <Text
          className={cn(
            'text-[17px] leading-[22px]',
            !largeText && 'flex-1',
            !visible && 'text-muted-foreground'
          )}
          numberOfLines={1}>
          {label}
        </Text>
        <Text className="text-[15px] leading-5 text-muted-foreground" numberOfLines={1}>
          {value}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={colors.grey3} />
    </Pressable>
  );
};

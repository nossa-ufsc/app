import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';
import { MenuDish } from '@/types';
import { formatDishName } from '../utils/menu';
import { MenuDishTraits, RISK_TEXT_CLASS, useDishTraits } from './menu-dish-traits';
import { animateNextLayout } from '@/utils/reduce-motion';

/** "Contém glúten · lácteos" em âmbar: a única coisa que precisa chamar atenção. */
export const RiskLine = ({ dish, named }: { dish: MenuDish; named?: boolean }) => {
  const risks = useDishTraits(dish).filter((trait) => trait.kind === 'risk');
  if (risks.length === 0) return null;
  const text = risks.map((trait) => trait.label).join(' · ');
  return (
    <Text className={`text-[13px] leading-[18px] ${RISK_TEXT_CLASS}`}>
      {named ? `${formatDishName(dish.nome)}: ${text}` : text}
    </Text>
  );
};

/**
 * Item do cardápio numa lista agrupada: nome à esquerda e o tipo (salada,
 * molho…) em cinza à direita. Se houver ingredientes, um toque abre os
 * detalhes ali mesmo.
 */
export const MenuDishRow = ({ dish }: { dish: MenuDish }) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const [expanded, setExpanded] = useState(false);
  const traits = useDishTraits(dish).filter((trait) => trait.kind === 'muted');
  const hasDetails = !!dish.ingredientes || traits.length > 0;
  const kind = dish.categoria === 'base' ? null : t(`menu.kinds.${dish.categoria}`, '');

  return (
    <Pressable
      disabled={!hasDetails}
      accessibilityRole={hasDetails ? 'button' : undefined}
      accessibilityState={hasDetails ? { expanded } : undefined}
      accessibilityHint={hasDetails ? t('menu.ingredientsHint') : undefined}
      onPress={() => {
        Haptics.selectionAsync();
        animateNextLayout();
        setExpanded((value) => !value);
      }}
      className="active:bg-foreground/5 min-h-11 px-4 py-3">
      <View className="flex-row items-center gap-3">
        <Text className="flex-1 text-[17px] leading-[22px]">{formatDishName(dish.nome)}</Text>
        {kind ? <Text className="text-[15px] text-muted-foreground">{kind}</Text> : null}
        {hasDetails ? (
          <Ionicons
            name="chevron-down"
            size={14}
            color={colors.grey3}
            style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }}
          />
        ) : null}
      </View>
      <View className="mt-0.5">
        <RiskLine dish={dish} />
      </View>
      {expanded ? (
        <View className="mt-1.5 gap-1.5">
          {dish.ingredientes ? (
            <Text className="text-[15px] leading-5 text-muted-foreground">
              {formatDishName(dish.ingredientes)}
            </Text>
          ) : null}
          <MenuDishTraits traits={traits} />
        </View>
      ) : null}
    </Pressable>
  );
};

import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';

import { Text } from '@/ui/text';
import { Group, GroupLabel, Row } from '@/ui/grouped-list';
import { Ionicons } from '@expo/vector-icons';
import { useColorScheme } from '@/utils/use-color-scheme';
import { cn } from '@/utils/cn';
import { Menu, MenuDish, MenuItem, MenuMeal } from '@/types';
import { useMenuStore } from '../hooks/use-menu-store';
import { dayHasMealSplit, filterDishesByMeal, formatDishName } from '../utils/menu';
import { MenuDishRow, RiskLine } from './menu-dish-row';
import { MenuDishTraits, useDishTraits } from './menu-dish-traits';
import { MenuSourceFooter } from './menu-source-footer';
import { animateNextLayout } from '@/utils/reduce-motion';

/** Ordem do que vem depois do prato principal, do mais ao menos importante. */
const SIDE_ORDER = ['base', 'salada', 'molho', 'sobremesa'] as const;

/** Joinville marca dias sem refeição com um item "SEM ATENDIMENTO". */
const CLOSED_DAY = /sem atendimento/i;

const byCategory = (dishes: MenuDish[], category: string) =>
  dishes.filter((dish) => dish.categoria === category);

const joinNames = (dishes: MenuDish[], and: string) => {
  const names = dishes.map((dish) => formatDishName(dish.nome));
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1].toLowerCase()}`;
};

/** Refeições do dia como títulos: a escolhida em preto, as outras em cinza. */
const MealTabs = <K extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { key: K; label: string }[];
  value: K;
  onChange: (key: K) => void;
}) => (
  <View className="flex-row flex-wrap gap-x-4 gap-y-1 px-1" accessibilityRole="tablist">
    {tabs.map((tab) => {
      const selected = tab.key === value;
      return (
        <Pressable
          key={tab.key}
          hitSlop={8}
          disabled={tabs.length === 1}
          accessibilityRole="tab"
          accessibilityState={{ selected }}
          onPress={() => {
            if (selected) return;
            Haptics.selectionAsync();
            animateNextLayout();
            onChange(tab.key);
          }}
          className="active:opacity-60">
          <Text
            className={cn(
              'text-[17px] font-semibold leading-[22px]',
              !selected && 'text-muted-foreground/50'
            )}>
            {tab.label}
          </Text>
        </Pressable>
      );
    })}
  </View>
);

/** Até as 9h o café da manhã é o que interessa (Joinville serve das 7h às 8h30). */
const breakfastTime = (now = new Date()) => now.getHours() < 9;

/**
 * O prato do dia em destaque: principal grande, guarnição logo abaixo e a opção
 * vegetariana. Ingredientes e alergênicos ficam a um toque.
 */
const MenuHero = ({
  main,
  sides,
  vegetarian,
}: {
  main: MenuDish[];
  sides: MenuDish[];
  vegetarian: MenuDish[];
}) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const [open, setOpen] = useState(false);
  const and = t('menu.and');
  const featured = [...main, ...sides, ...vegetarian];
  const withIngredients = featured.filter((dish) => dish.ingredientes || dish.alergenos);

  const expandable = withIngredients.length > 0;

  return (
    <Pressable
      disabled={!expandable}
      accessibilityRole={expandable ? 'button' : undefined}
      accessibilityState={expandable ? { expanded: open } : undefined}
      accessibilityHint={expandable ? t('menu.ingredientsHint') : undefined}
      onPress={() => {
        Haptics.selectionAsync();
        animateNextLayout();
        setOpen((value) => !value);
      }}
      className="px-1 active:opacity-70">
      <View className="flex-row items-start gap-3">
        <View className="flex-1">
          <Text className="text-[28px] font-semibold leading-[34px]">{joinNames(main, and)}</Text>
          {sides.length > 0 ? (
            <Text className="mt-1 text-[17px] leading-[22px] text-muted-foreground">
              {t('menu.withSide', { side: joinNames(sides, and).toLowerCase() })}
            </Text>
          ) : null}
        </View>
        {expandable ? (
          <Ionicons
            name="chevron-down"
            size={16}
            color={colors.grey3}
            style={{ marginTop: 10, transform: [{ rotate: open ? '180deg' : '0deg' }] }}
          />
        ) : null}
      </View>
      {vegetarian.length > 0 ? (
        <Text className="mt-3 text-[17px] leading-[22px]">
          <Text className="text-[17px] text-muted-foreground">{`${t('menu.vegetarian')}  `}</Text>
          {joinNames(vegetarian, and)}
        </Text>
      ) : null}
      <View className="mt-2 gap-1">
        {featured.map((dish, index) => (
          <RiskLine key={index} dish={dish} named={featured.length > 1} />
        ))}
      </View>
      {open ? (
        <View className="mt-3 gap-3">
          {withIngredients.map((dish, index) => (
            <HeroDetails key={index} dish={dish} titled={withIngredients.length > 1} />
          ))}
        </View>
      ) : null}
    </Pressable>
  );
};

const HeroDetails = ({ dish, titled }: { dish: MenuDish; titled: boolean }) => {
  const traits = useDishTraits(dish).filter((trait) => trait.kind === 'muted');
  return (
    <View className="gap-1">
      {titled ? (
        <Text className="text-[13px] font-semibold text-muted-foreground">
          {formatDishName(dish.nome)}
        </Text>
      ) : null}
      {dish.ingredientes ? (
        <Text className="text-[15px] leading-5 text-muted-foreground">
          {formatDishName(dish.ingredientes)}
        </Text>
      ) : null}
      <MenuDishTraits traits={traits} />
    </View>
  );
};

const MEALS: MenuMeal[] = ['almoco', 'jantar'];

interface MenuDayViewProps {
  menu: Menu;
  day: MenuItem;
  dishes: MenuDish[];
}

type MealTab = MenuMeal | 'cafe' | 'todas';

export const MenuDayView = ({ menu, day, dishes }: MenuDayViewProps) => {
  const { t } = useTranslation();
  const selectedMeal = useMenuStore((s) => s.selectedMeal);
  const setSelectedMeal = useMenuStore((s) => s.setSelectedMeal);
  const breakfast = day.cafe ?? [];
  const [showBreakfast, setShowBreakfast] = useState(() => breakfast.length > 0 && breakfastTime());

  const hasMealSplit = dayHasMealSplit(dishes);
  const visible = useMemo(
    () => filterDishesByMeal(dishes, hasMealSplit ? selectedMeal : null),
    [dishes, hasMealSplit, selectedMeal]
  );

  const meat = byCategory(visible, 'carne');
  const vegetarian = byCategory(visible, 'vegetariano');
  // Sem carne (RUs só vegetarianos), a opção vegetariana vira o prato principal.
  const main = meat.length > 0 ? meat : vegetarian;
  const sides = byCategory(visible, 'guarnicao');
  const rest = SIDE_ORDER.flatMap((category) => byCategory(visible, category));
  const others = byCategory(visible, 'outro');
  const closed = dishes.some((dish) => CLOSED_DAY.test(dish.nome));

  const mealsLabel = menu.refeicoes?.length
    ? menu.refeicoes
        .map((meal, index) => {
          const label = t(`menu.meals.${meal}`);
          return index === 0 ? label : label.toLowerCase();
        })
        .join(` ${t('menu.and')} `)
    : t('menu.meals.almoco');

  // Abas: café (se houver), depois almoço/jantar separados ou num título só.
  const tabs: { key: MealTab; label: string }[] = [
    ...(breakfast.length ? [{ key: 'cafe' as const, label: t('menu.meals.cafe') }] : []),
    ...(hasMealSplit
      ? MEALS.map((meal) => ({ key: meal, label: t(`menu.meals.${meal}`) }))
      : [{ key: 'todas' as const, label: mealsLabel }]),
  ];
  const activeTab: MealTab = showBreakfast ? 'cafe' : hasMealSplit ? selectedMeal : 'todas';
  const showTabs = tabs.length > 1 || hasMealSplit || !!menu.refeicoes?.length;

  return (
    <View className="gap-6">
      {showTabs ? (
        <MealTabs
          tabs={tabs}
          value={activeTab}
          onChange={(key) => {
            setShowBreakfast(key === 'cafe');
            if (key === 'almoco' || key === 'jantar') setSelectedMeal(key);
          }}
        />
      ) : null}

      {showBreakfast ? (
        <Group>
          {breakfast.map((item, index) => (
            <Row key={`${item}-${index}`} title={formatDishName(item)} />
          ))}
        </Group>
      ) : closed ? (
        <Text className="px-1 text-[17px] text-muted-foreground">{t('menu.closedDay')}</Text>
      ) : visible.length === 0 ? (
        <Text className="px-1 text-[17px] text-muted-foreground">{t('menu.noMenuForMeal')}</Text>
      ) : (
        <>
          {main.length > 0 ? (
            <MenuHero main={main} sides={sides} vegetarian={meat.length > 0 ? vegetarian : []} />
          ) : null}

          {rest.length > 0 ? (
            <Group>
              {rest.map((dish, index) => (
                <MenuDishRow key={`${dish.nome}-${index}`} dish={dish} />
              ))}
            </Group>
          ) : null}

          {others.length > 0 ? (
            <View>
              <GroupLabel title={t('menu.categories.outro')} />
              <Group>
                {others.map((dish, index) => (
                  <MenuDishRow key={`${dish.nome}-${index}`} dish={dish} />
                ))}
              </Group>
            </View>
          ) : null}
        </>
      )}

      <MenuSourceFooter sourceUrl={menu.fonteUrl} updatedAt={menu.atualizadoEm} />
    </View>
  );
};

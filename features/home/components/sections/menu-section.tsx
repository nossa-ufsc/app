import { Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';

import { joinDishNames, type MenuDaySummary } from '@/features/menu/utils/menu';
import type { HomeLayouts, MenuCategory } from '@/types';
import { SectionHeader } from '@/ui/section-header';
import { SkeletonBlock as Bar, SkeletonPulse } from '@/ui/skeleton';
import { Text } from '@/ui/text';
import { cn } from '@/utils/cn';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { capitalize, noOrphan, useRuToday, type RuToday } from '../../hooks/use-home-today';
import { openMenu } from '../home-ui';
import { reveal } from './motion';
import { useLargeText } from './use-large-text';

type Layout = HomeLayouts['menu'];
type Dishes = Extract<MenuDaySummary, { status: 'dishes' }>;

const STATUS_TEXT = {
  image: 'homeHub.imageMenu',
  closed: 'menu.closedTitle',
  closedDay: 'homeHub.menuClosedDay',
  error: 'menu.loadError',
  none: 'homeHub.noMenu',
} as const;

export const MenuSection = ({ now, layout }: { now: Date; layout: Layout }) => {
  const { t } = useTranslation();
  const { tomorrow, meal, today, upcoming } = useRuToday(now);
  const mealLabel = t(`menu.meals.${meal}`).toLowerCase();
  const title = capitalize(
    tomorrow ? `${t('homeHub.tomorrow').toLowerCase()}, ${mealLabel}` : mealLabel
  );

  return (
    <Pressable onPress={openMenu} className="mb-10 px-5 active:opacity-70">
      <SectionHeader title={title} action={t('homeHub.weekMenu')} onAction={openMenu} />
      {today.status === 'loading' ? (
        <MenuSkeleton layout={layout} />
      ) : (
        <Animated.View entering={reveal}>
          <MenuContent today={today} upcoming={upcoming} layout={layout} />
        </Animated.View>
      )}
    </Pressable>
  );
};

export const MenuContent = ({
  today,
  upcoming,
  layout,
}: Pick<RuToday, 'today' | 'upcoming'> & { layout: Layout }) => {
  const { t } = useTranslation();
  if (today.status === 'loading') return <MenuSkeleton layout={layout} />;
  return (
    <>
      {today.status === 'dishes' ? (
        <MainDish menu={today} layout={layout} />
      ) : (
        <Text className="text-[15px] text-muted-foreground">{t(STATUS_TEXT[today.status])}</Text>
      )}
      {layout === 'days' && upcoming.length > 0 ? <UpcomingDays days={upcoming} /> : null}
    </>
  );
};

const lowerFirst = (v: string) => v.charAt(0).toLowerCase() + v.slice(1);

/** Prato e guarnição. No "Prato do dia" ele é o destaque; nos outros divide espaço com a lista. */
const MainDish = ({ menu, layout }: { menu: Dishes; layout: Layout }) => {
  const { t } = useTranslation();
  const largeText = useLargeText();
  // O cardápio antigo, só em texto, não tem o que detalhar.
  const full = layout === 'full' && menu.dishes.length > 0;
  const hero = layout === 'dish' || (layout === 'full' && !full);
  const all = (category: MenuCategory) =>
    joinDishNames(
      menu.dishes.filter((dish) => dish.categoria === category),
      t('menu.and')
    );
  // O RU às vezes serve duas carnes ou guarnições: o "Completo" não pode esconder nenhuma.
  const main = full ? all('carne') || all('vegetariano') : menu.main;
  const side = full ? all('guarnicao') : menu.side;

  return (
    <>
      <Text
        className={cn(
          'font-semibold',
          hero && !largeText
            ? 'text-[28px] leading-[34px]'
            : hero || full
              ? 'text-[20px] leading-[26px]'
              : 'text-[17px] leading-[22px]'
        )}
        style={hero ? { letterSpacing: -0.4 } : undefined}>
        {noOrphan(main)}
      </Text>
      {side ? (
        <Text
          className={cn(
            'text-muted-foreground',
            hero ? 'mt-1 text-[17px] leading-[22px]' : 'mt-0.5 text-[15px] leading-5'
          )}>
          {t('homeHub.withSide', { side: lowerFirst(side) })}
        </Text>
      ) : null}
      {hero && menu.vegetarian ? (
        <View className="mt-4 border-t border-border pt-3">
          <Text className="text-[13px] leading-4 text-muted-foreground">
            {t('homeHub.vegetarianOption')}
          </Text>
          <Text className="mt-1 text-[15px] leading-5 font-medium">{menu.vegetarian}</Text>
        </View>
      ) : null}
      {full ? <FullMeal vegetarian={all('carne') ? all('vegetariano') : ''} valueOf={all} /> : null}
    </>
  );
};

/** O resto da bandeja, na ordem em que se monta o prato. */
const FULL_MEAL_ROWS = [
  { category: 'base', label: 'homeHub.sides' },
  { category: 'salada', label: 'menu.kinds.salada' },
  { category: 'molho', label: 'menu.kinds.molho' },
  { category: 'sobremesa', label: 'menu.kinds.sobremesa' },
  { category: 'outro', label: 'menu.categories.outro' },
] as const satisfies { category: MenuCategory; label: string }[];

const FullMeal = ({
  vegetarian,
  valueOf,
}: {
  /** Vazio quando a opção vegetariana já é o prato principal ali em cima. */
  vegetarian: string;
  valueOf: (category: MenuCategory) => string;
}) => {
  const { t } = useTranslation();
  const stacked = useLargeText();
  const rows = [
    { key: 'vegetariano', label: t('menu.vegetarian'), value: vegetarian },
    ...FULL_MEAL_ROWS.map(({ category, label }) => ({
      key: category,
      label: t(label),
      value: valueOf(category),
    })),
  ].filter((row) => row.value);
  if (rows.length === 0) return null;

  return (
    <View className="mt-3 gap-1.5 border-t border-border pt-3">
      {rows.map((row) => (
        <View key={row.key} className={stacked ? 'mb-1.5' : 'flex-row gap-3'}>
          <Text
            className={cn(
              'text-[15px] leading-5 text-muted-foreground',
              !stacked && 'w-[30%] max-w-32'
            )}>
            {row.label}
          </Text>
          <Text className={cn('text-[15px] leading-5', !stacked && 'flex-1')}>{row.value}</Text>
        </View>
      ))}
    </View>
  );
};

const UpcomingDays = ({ days }: { days: RuToday['upcoming'] }) => {
  const { t } = useTranslation();
  const stacked = useLargeText();
  return (
    <View className="mt-3 gap-2 border-t border-border pt-3">
      {days.map(({ date, menu }) => (
        <View key={date.getTime()} className={stacked ? 'mb-1' : 'flex-row gap-3'}>
          <Text
            className={cn(
              'text-[15px] leading-5 text-muted-foreground',
              !stacked && 'w-[12%] min-w-9'
            )}>
            {capitalize(
              date.toLocaleDateString(getDateLocale(), { weekday: 'short' }).replace('.', '')
            )}
          </Text>
          <Text
            numberOfLines={stacked ? 2 : 1}
            className={cn(
              'text-[15px] leading-5',
              !stacked && 'flex-1',
              menu.status === 'closedDay' && 'text-muted-foreground'
            )}>
            {menu.status === 'closedDay' ? t('homeHub.menuClosedDay') : menu.main}
          </Text>
        </View>
      ))}
    </View>
  );
};

/** Mesmo desenho de cada layout, para nada pular quando o cardápio chega. */
const MenuSkeleton = ({ layout }: { layout: Layout }) => {
  if (layout === 'dish') {
    return (
      <SkeletonPulse>
        <Bar width="78%" height={26} radius={7} className="mt-1" />
        <Bar width="46%" height={26} radius={7} className="mt-2" />
        <Bar width="52%" height={15} className="mt-3" />
        <View className="mt-5 border-t border-border pt-3">
          <Bar width={120} height={11} />
          <Bar width="60%" height={14} className="mt-2" />
        </View>
      </SkeletonPulse>
    );
  }
  const rows = layout === 'full' ? [0.62, 0.48, 0.4, 0.28] : [0.66, 0.74, 0.58];
  return (
    <SkeletonPulse>
      <Bar width="70%" height={layout === 'full' ? 19 : 16} className="mt-1" />
      <Bar width="46%" height={14} className="mt-2" />
      <View className="mt-3 gap-3 border-t border-border pt-4">
        {rows.map((width, index) => (
          <View key={index} className="flex-row gap-3">
            <Bar width={layout === 'full' ? '26%' : 30} height={13} />
            <Bar width={`${width * 100}%`} height={13} />
          </View>
        ))}
      </View>
    </SkeletonPulse>
  );
};

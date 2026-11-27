import { Pressable, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useBrand } from '@/theme/brand';
import { useMenuRestaurant } from '../hooks/use-menu-restaurant';
import { isRestaurantClosed } from '../utils/restaurants';
import { Text } from '@/ui/text';
import { Menu } from '@/types';
import {
  dateForMenuWeekDay,
  formatMenuItem,
  getMenuForDay,
  hasImageMenu,
  isMenuOutdated,
} from '../utils/menu';
import { Group, Row } from '@/ui/grouped-list';
import { Container } from '@/ui/container';
import { openExternalUrl } from '@/utils/open-external-url';
import { useMenuStore } from '../hooks/use-menu-store';
import { MenuImage } from './menu-image';
import { MenuDayView } from './menu-day-view';
import { MenuSourceFooter } from './menu-source-footer';
import { useTranslation } from 'react-i18next';
import { RISK_TEXT_CLASS } from './menu-dish-traits';
import { SkeletonBlock as Bar, SkeletonPulse } from '@/ui/skeleton';
import { cn } from '@/utils/cn';

interface MenuDisplayProps {
  menu: Menu | undefined;
  isLoading: boolean;
  error: Error | null;
}

const EmptyState = ({ message, title }: { message: string; title?: string }) => {
  const { t } = useTranslation();
  return (
    <View className="flex-1 items-center px-8 pt-24">
      <Text className="text-center text-[20px] font-semibold">
        {title ?? t('menu.noMenuTitle')}
      </Text>
      <Text className="mt-1.5 text-center text-[15px] text-muted-foreground">{message}</Text>
    </View>
  );
};

/** RU fechado temporariamente: o motivo fica no comunicado do próprio RU. */
const ClosedState = ({ name, noticeUrl }: { name: string; noticeUrl: string }) => {
  const { t } = useTranslation();
  const brand = useBrand();
  return (
    <View className="flex-1 items-center px-8 pt-24">
      <Text className="text-center text-[20px] font-semibold">{t('menu.closedTitle')}</Text>
      <Text className="mt-1.5 text-center text-[15px] leading-5 text-muted-foreground">
        {t('menu.closedMessage', { name })}
      </Text>
      <Pressable
        accessibilityRole="link"
        hitSlop={8}
        onPress={() => {
          Haptics.selectionAsync();
          openExternalUrl(noticeUrl);
        }}
        className="mt-4 active:opacity-60">
        <Text className="text-[15px]" style={{ color: brand.ink }}>
          {t('menu.closedNotice')}
        </Text>
      </Pressable>
    </View>
  );
};

export const MenuDisplay = ({ menu, isLoading, error }: MenuDisplayProps) => {
  const { t } = useTranslation();
  const selectedDay = useMenuStore((state) => state.selectedDay);
  const { selected } = useMenuRestaurant();

  if (isLoading) {
    return <MenuSkeleton />;
  }

  if (isRestaurantClosed(selected, menu)) {
    return <ClosedState name={selected.label} noticeUrl={selected.closure.noticeUrl} />;
  }

  if (error) {
    return <EmptyState title={t('common.errorTitle')} message={t('menu.loadError')} />;
  }

  // `null` do servidor = o RU ainda não publicou o cardápio desta semana.
  if (!menu) {
    return <EmptyState message={t('menu.notPublished')} />;
  }

  if (hasImageMenu(menu)) {
    return (
      <Container scrollable autoPadding={false} contentClassName="gap-6 px-4 pt-5 pb-10">
        <View>
          <MenuImage uri={(menu.cardapio as { url_imagem: string }).url_imagem} />
        </View>
        <MenuSourceFooter sourceUrl={menu.fonteUrl} updatedAt={menu.atualizadoEm} />
      </Container>
    );
  }

  // Vencido (semana ainda não publicada ou cópia offline): mesmo dia da semana, com aviso.
  const outdated = isMenuOutdated(menu);
  const dayMenu = getMenuForDay(menu, dateForMenuWeekDay(menu, selectedDay), {
    allowOutdated: true,
  });
  const dishes = dayMenu?.pratos?.length ? dayMenu.pratos : null;

  if (!dishes && !dayMenu?.itens?.length) {
    return <EmptyState message={t(outdated ? 'menu.outdatedWarning' : 'menu.noMenuForDay')} />;
  }

  return (
    <Container scrollable autoPadding={false} contentClassName="px-4 pt-5 pb-10">
      {outdated && (
        <Text className={`mb-4 px-1 text-[13px] ${RISK_TEXT_CLASS}`}>
          {t('menu.outdatedWarning')}
        </Text>
      )}

      {dishes ? (
        <MenuDayView key={selectedDay} menu={menu} day={dayMenu!} dishes={dishes} />
      ) : (
        <View className="gap-6">
          <Group>
            {dayMenu!.itens.map((item, index) => (
              <Row key={index} title={formatMenuItem(item)} />
            ))}
          </Group>
          <MenuSourceFooter sourceUrl={menu.fonteUrl} updatedAt={menu.atualizadoEm} />
        </View>
      )}
    </Container>
  );
};

/** Mesmo desenho do dia: refeições, prato principal, guarnição e a lista do resto. */
const MenuSkeleton = () => (
  <SkeletonPulse className="px-4 pt-5">
    <View className="flex-row gap-4 px-1">
      <Bar width={64} height={17} />
      <Bar width={56} height={17} />
    </View>
    <View className="mt-6 px-1">
      <Bar width="62%" height={26} radius={7} />
      <Bar width="30%" height={15} className="mt-2.5" />
    </View>
    <View className="mt-7 overflow-hidden rounded-xl bg-card" style={{ borderCurve: 'continuous' }}>
      {[0.48, 0.36, 0.42, 0.4, 0.52, 0.3].map((w, idx) => (
        <View key={idx} className={cn('px-4 py-3.5', idx > 0 && 'border-t border-border')}>
          <Bar width={`${w * 100}%`} height={15} />
        </View>
      ))}
    </View>
  </SkeletonPulse>
);

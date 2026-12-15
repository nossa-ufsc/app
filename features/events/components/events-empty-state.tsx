import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/ui/empty-state';
import { Button } from '@/ui/button';
import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';
import type { EventCategory } from '@/types';
import { EVENT_CATEGORY_META } from '../utils/event-category-meta';

export const EventsEmptyState = ({ onAdd }: { onAdd?: () => void }) => {
  const { t } = useTranslation();
  return (
    <EmptyState title={t('events.emptyTitle')} subtitle={t('events.emptySubtitle')}>
      {onAdd ? (
        <Button variant="tonal" className="mt-5" onPress={onAdd}>
          {t('events.emptyAction')}
        </Button>
      ) : null}
    </EmptyState>
  );
};

/** Filtro de categoria sem nenhum evento visível (ex.: os que sobraram já terminaram). */
export const EventsCategoryEmptyState = ({
  category,
  onShowAll,
}: {
  category: EventCategory;
  onShowAll: () => void;
}) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  return (
    <View className="flex-1 items-center justify-center px-8 py-16">
      <View className="mb-4 h-16 w-16 items-center justify-center rounded-full bg-gray-500/10 dark:bg-gray-500/20">
        <Ionicons name={EVENT_CATEGORY_META[category].icon} size={30} color={colors.grey} />
      </View>
      <Text className="text-center text-lg font-medium">
        {t('events.categoryEmptyTitle', { category: t(`events.categoryFilters.${category}`) })}
      </Text>
      <Text className="mt-2 text-center text-muted-foreground">
        {t('events.categoryEmptySubtitle')}
      </Text>
      <Button variant="tonal" className="mt-5" onPress={onShowAll}>
        {t('events.categoryEmptyAction')}
      </Button>
    </View>
  );
};

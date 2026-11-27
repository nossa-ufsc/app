import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/ui/empty-state';
import { Button } from '@/ui/button';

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

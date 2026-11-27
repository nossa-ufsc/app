import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/ui/empty-state';

export const NoClasses = ({ isToday = true }: { isToday?: boolean }) => {
  const { t } = useTranslation();
  return (
    <EmptyState
      title={isToday ? t('home.noClassesTitle') : t('home.noClassesOnDay')}
      subtitle={t('home.noClassesSubtitle')}
    />
  );
};

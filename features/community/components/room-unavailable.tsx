import { router, Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';

/**
 * A matéria do link não está na grade deste semestre (push antigo, troca de
 * semestre, código de outra pessoa). Antes a tela ficava em branco.
 */
export const RoomUnavailable = () => {
  const { t } = useTranslation();
  return (
    <>
      <Stack.Screen options={{ title: '' }} />
      <EmptyState
        title={t('subjectRoom.unavailableTitle')}
        subtitle={t('subjectRoom.unavailableSubtitle')}>
        {router.canGoBack() ? (
          <Button variant="tonal" className="mt-5" onPress={() => router.back()}>
            {t('common.back')}
          </Button>
        ) : null}
      </EmptyState>
    </>
  );
};

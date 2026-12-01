import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';

import { SettingsAction, TabHeader, TabHeaderAction } from '@/ui/tab-header';
import { useAgendaModeStore } from '../hooks/use-agenda-mode';
import { MonthButton } from './month-buton';

/** No calendário, o mês fica entre o título e as ações (toque para trocar). */
export const AgendaTabHeader = () => {
  const { t } = useTranslation();
  const mode = useAgendaModeStore((state) => state.mode);
  const toggleMode = useAgendaModeStore((state) => state.toggle);
  const isCalendar = mode === 'calendar';

  return (
    <TabHeader
      title={t('tabs.calendar')}
      right={
        <>
          {isCalendar ? <MonthButton /> : null}
          <TabHeaderAction
            icon={isCalendar ? 'list-outline' : 'calendar-outline'}
            label={isCalendar ? t('agenda.showSchedule') : t('agenda.showCalendar')}
            onPress={() => {
              Haptics.selectionAsync();
              toggleMode();
            }}
          />
          <SettingsAction />
        </>
      }
    />
  );
};

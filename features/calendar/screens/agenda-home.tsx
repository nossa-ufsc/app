import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { SchedulesHome } from '@/features/home/screens/schedules-home';
import { CalendarHome } from './calendar-home';
import { useAgendaModeStore } from '../hooks/use-agenda-mode';
import { AgendaTabHeader } from '../components/agenda-tab-header';
import { TabScreen } from '@/ui/tab-header';

/** Grade da semana e calendário na mesma aba; o botão no cabeçalho alterna com um fade curto. */
export const AgendaHome = () => {
  const mode = useAgendaModeStore((state) => state.mode);

  return (
    <TabScreen header={<AgendaTabHeader />}>
      <Animated.View
        key={mode}
        className="flex-1"
        entering={FadeIn.duration(220)}
        exiting={FadeOut.duration(120)}>
        {mode === 'schedule' ? <SchedulesHome /> : <CalendarHome />}
      </Animated.View>
    </TabScreen>
  );
};

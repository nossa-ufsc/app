import { Stack } from 'expo-router';
import { useEventsHeader } from '@/features/events/hooks/use-events-header';
import { EventsHome } from '@/features/events/screens/events-home';

// Os eventos para quem tirou a aba da barra (features/tab-bar/utils/open-tab.ts).
export default function EventsListRoute() {
  return (
    <>
      <Stack.Screen options={useEventsHeader({ settings: false })} />
      <EventsHome />
    </>
  );
}

export { ErrorBoundary } from '@/ui/error-boundary';

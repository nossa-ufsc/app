import { EventDetails } from '@/features/events/screens/event-details';
import { ActionSheetProvider } from '@/ui/action-sheet';

export default function EventDetailsScreen() {
  // Modal nativo: o sheet de ações (aviso de presença) precisa morar dentro dele.
  return (
    <ActionSheetProvider ownPortal>
      <EventDetails />
    </ActionSheetProvider>
  );
}

export { ErrorBoundary } from '@/ui/error-boundary';

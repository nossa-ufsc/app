import { ActionSheetProvider } from '@/ui/action-sheet';
import { NewEvent } from '@/features/events/screens/new-event';

export default function NewEventScreen() {
  // Modal nativo: o sheet de confirmação (ex.: descartar rascunho) precisa morar
  // dentro dele, senão abre por baixo do modal.
  return (
    <ActionSheetProvider ownPortal>
      <NewEvent />
    </ActionSheetProvider>
  );
}

export { ErrorBoundary } from '@/ui/error-boundary';

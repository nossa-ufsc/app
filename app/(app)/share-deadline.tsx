import { ActionSheetProvider } from '@/ui/action-sheet';
import { ShareDeadlineScreen } from '@/features/community/screens/share-deadline';

export default function ShareDeadlineRoute() {
  // Modal nativo: o sheet de confirmação (ex.: descartar rascunho) precisa morar
  // dentro dele, senão abre por baixo do modal.
  return (
    <ActionSheetProvider ownPortal>
      <ShareDeadlineScreen />
    </ActionSheetProvider>
  );
}

export { ErrorBoundary } from '@/ui/error-boundary';

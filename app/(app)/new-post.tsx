import { ActionSheetProvider } from '@/ui/action-sheet';
import { NewPostScreen } from '@/features/community/screens/new-post';

export default function NewPostRoute() {
  // Modal nativo: o sheet de confirmação (ex.: descartar rascunho) precisa morar
  // dentro dele, senão abre por baixo do modal.
  return (
    <ActionSheetProvider ownPortal>
      <NewPostScreen />
    </ActionSheetProvider>
  );
}

export { ErrorBoundary } from '@/ui/error-boundary';

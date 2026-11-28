import { ActionSheetProvider } from '@/ui/action-sheet';
import { EditPostScreen } from '@/features/community/screens/edit-post';

export default function EditPostRoute() {
  // Modal nativo: o sheet de descartar alterações precisa morar dentro dele.
  return (
    <ActionSheetProvider ownPortal>
      <EditPostScreen />
    </ActionSheetProvider>
  );
}

export { ErrorBoundary } from '@/ui/error-boundary';

import { ActionSheetProvider } from '@/ui/action-sheet';
import { EditGradeItemsScreen } from '@/features/grades/screens/edit-grade-items';

export default function EditGradeItemsRoute() {
  // Modal nativo: o sheet de descartar alterações precisa morar dentro dele.
  return (
    <ActionSheetProvider ownPortal>
      <EditGradeItemsScreen />
    </ActionSheetProvider>
  );
}

export { ErrorBoundary } from '@/ui/error-boundary';

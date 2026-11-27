import { ActionSheetProvider } from '@/ui/action-sheet';
import { ProfileEditor } from '@/features/profile/screens/profile-editor';

export default function EditProfileRoute() {
  // Modal nativo: o sheet de confirmação (ex.: descartar rascunho) precisa morar
  // dentro dele, senão abre por baixo do modal.
  return (
    <ActionSheetProvider ownPortal>
      <ProfileEditor mode="edit" />
    </ActionSheetProvider>
  );
}

export { ErrorBoundary } from '@/ui/error-boundary';

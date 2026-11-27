import { SettingsModal } from '@/features/settings/screens/settings-modal';
import { ActionSheetProvider } from '@/ui/action-sheet';

export default function Modal() {
  // Modal nativo: o sheet de ações precisa morar dentro dele, não na raiz.
  return (
    <ActionSheetProvider ownPortal>
      <SettingsModal />
    </ActionSheetProvider>
  );
}

export { ErrorBoundary } from '@/ui/error-boundary';

import { ActionSheetProvider } from '@/ui/action-sheet';
import { CustomizeTabsScreen } from '@/features/tab-bar/screens/customize-tabs';

export default function CustomizeTabsRoute() {
  return (
    <ActionSheetProvider ownPortal>
      <CustomizeTabsScreen />
    </ActionSheetProvider>
  );
}

export { ErrorBoundary } from '@/ui/error-boundary';

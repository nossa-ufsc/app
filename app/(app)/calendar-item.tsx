import { ActionSheetProvider } from '@/ui/action-sheet';
import { CalendarItemScreen } from '@/features/calendar/screens/calendar-item';

export default function CalendarItemRoute() {
  // Modal nativo: o sheet das regras (primeira publicação) precisa morar dentro dele.
  return (
    <ActionSheetProvider ownPortal>
      <CalendarItemScreen />
    </ActionSheetProvider>
  );
}

export { ErrorBoundary } from '@/ui/error-boundary';

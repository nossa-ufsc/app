import { Stack } from 'expo-router';
import { useCommunityHeader } from '@/features/community/hooks/use-community-header';
import { CommunityHome } from '@/features/community/screens/community-home';

// A comunidade para quem tirou a aba da barra (features/tab-bar/utils/open-tab.ts).
export default function ForumRoute() {
  return (
    <>
      <Stack.Screen options={useCommunityHeader({ settings: false })} />
      <CommunityHome />
    </>
  );
}

export { ErrorBoundary } from '@/ui/error-boundary';

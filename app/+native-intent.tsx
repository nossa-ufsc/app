import { Platform } from 'react-native';

import {
  FIXED_TAB,
  isRootLaunch,
  resolveMainTab,
  resolveTabs,
  TAB_ROUTES,
} from '@/features/tab-bar/utils/tabs';
import { useEnvironmentStore } from '@/utils/use-environment-store';

// This is necessary due to the OAuth client not being ours for now,
// resulting in a different redirectUrl and consequently not enabling redirection.
// This is a temporary solution to allow the Android app to work with the OAuth client.
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  if (path.includes('tccleal://tccleal.setic_oauth.ufsc.br') && Platform.OS === 'android') {
    const newPath = path.replace(
      'tccleal://tccleal.setic_oauth.ufsc.br',
      'nossa-ufsc://onboarding'
    );

    return newPath;
  }

  // Aberto pelo ícone: começa direto na aba principal, sem passar pela Início.
  if (initial && isRootLaunch(path)) {
    const { tabs, mainTab } = useEnvironmentStore.getState();
    const main = resolveMainTab(mainTab, resolveTabs(tabs));
    if (main !== FIXED_TAB) return TAB_ROUTES[main];
  }

  return path;
}

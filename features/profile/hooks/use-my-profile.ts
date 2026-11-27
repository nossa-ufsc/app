import { useConvexAuth, useQuery as useConvexQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { isConvexConfigured } from '@/utils/convex';
import { useEnvironmentStore } from '@/utils/use-environment-store';

export const useMyProfile = () => {
  const { isAuthenticated: isConvexAuth, isLoading: isAuthLoading } = useConvexAuth();
  const localUser = useEnvironmentStore((state) => state.user);
  const localCampus = useEnvironmentStore((state) => state.homeCampus ?? state.campus);

  const shouldQuery = isConvexConfigured && isConvexAuth;
  const remoteProfile = useConvexQuery(api.users.me, shouldQuery ? {} : 'skip');

  if (remoteProfile) {
    return {
      profile: remoteProfile,
      isLoading: false,
      isRemote: true,
      isAuthLoading: false,
    };
  }

  if (shouldQuery && remoteProfile === undefined) {
    return {
      profile: null,
      isLoading: true,
      isRemote: true,
      isAuthLoading: false,
    };
  }

  // Fallback local quando offline ou em modo dev sem Convex configurado.
  return {
    profile: localUser
      ? {
          _id: localUser.convexUserId ?? localUser.id,
          displayName: localUser.displayName ?? localUser.name,
          fullName: localUser.name,
          avatarUrl: null as string | null,
          bio: null as string | null,
          course: null as string | null,
          campus: localCampus ?? null,
          socialLinks: null,
          badges: ['verified_ufsc'],
          privacy: { showSocials: true, showInClassmates: true },
          acceptedGuidelinesAt: null as number | null,
          profileCompletedAt: null as number | null,
          createdAt: Date.now(),
        }
      : null,
    isLoading: false,
    isRemote: false,
    // Login do Convex ainda resolvendo: o fallback acima não tem bio/redes, então
    // quem edita o perfil precisa esperar o remoto (senão salvaria campos vazios).
    isAuthLoading: isConvexConfigured && isAuthLoading,
  };
};

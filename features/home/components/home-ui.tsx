import { Pressable, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { withUniwind } from 'uniwind';

import { useMyProfile } from '@/features/profile/hooks/use-my-profile';
import { UserAvatar } from '@/features/profile/components/user-avatar';
import { useTranslation } from 'react-i18next';

const StyledSafeAreaView = withUniwind(SafeAreaView);

export const haptic = () => Haptics.selectionAsync();

export const ProfileButton = ({ size = 36 }: { size?: number }) => {
  const { t } = useTranslation();
  const { profile } = useMyProfile();
  return (
    <Pressable
      accessibilityLabel={t('profile.myProfile')}
      onPress={() => {
        haptic();
        router.push('/profile/me');
      }}
      className="active:opacity-80">
      <UserAvatar
        name={profile?.displayName ?? 'UFSC'}
        avatarUrl={profile?.avatarUrl}
        size={size}
      />
    </Pressable>
  );
};

export const openSubject = (subjectId: string) => {
  haptic();
  router.push({ pathname: '/subject/[id]', params: { id: subjectId } });
};

export const openMenu = () => {
  haptic();
  router.push('/menu');
};

export const HomeScroll = ({ children }: { children: React.ReactNode }) => (
  <StyledSafeAreaView edges={['top', 'left', 'right']} className="flex-1 bg-background">
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      showsVerticalScrollIndicator={false}
      contentContainerClassName="pb-40">
      {children}
    </ScrollView>
  </StyledSafeAreaView>
);

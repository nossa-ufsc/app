import { Alert, Pressable, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as DropdownMenu from 'zeego/dropdown-menu';
import { Ionicons } from '@expo/vector-icons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useMutation as useConvexMutation, useQuery as useConvexQuery } from 'convex/react';
import { useTranslation } from 'react-i18next';

import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { Container } from '@/ui/container';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { SkeletonBlock, SkeletonPulse } from '@/ui/skeleton';
import { Text } from '@/ui/text';
import { useActionSheet } from '@/ui/action-sheet';
import { useToast } from '@/ui/toast';
import { Group, GroupLabel, Row } from '@/ui/grouped-list';
import { useBrand } from '@/theme/brand';
import { useColorScheme } from '@/utils/use-color-scheme';
import { isConvexConfigured } from '@/utils/convex';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { openExternalUrl } from '@/utils/open-external-url';
import { CAMPUS_LABELS } from '@/features/settings/utils/const';
import type { Campus } from '@/types';
import { useMyProfile } from '../hooks/use-my-profile';
import { UserAvatar } from '../components/user-avatar';
import { BadgePill } from '../components/badge-pill';
import { socialEntries } from '../components/social-links-row';

const CONVEX_ID = /^[a-z0-9]{20,40}$/;

export const PublicProfileScreen = () => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  const {
    profile: myProfile,
    isLoading: isLoadingMe,
    isRemote: isMeRemote,
    isAuthLoading,
  } = useMyProfile();
  const localUserId = useEnvironmentStore((state) => state.user?.convexUserId);

  const isOwnProfile =
    id === 'me' ||
    (!!myProfile?._id && id === String(myProfile._id)) ||
    (!!localUserId && id === localUserId);
  // Sem saber quem é a pessoa, o próprio perfil ganharia o menu de denunciar/bloquear.
  const knowsOwnIdentity = !isLoadingMe && !isAuthLoading && (isMeRemote || !!localUserId);
  // Link com id malformado (deep link antigo, colado errado) faria a query lançar
  // `ArgumentValidationError`; tratamos como "perfil não encontrado".
  const looksLikeId = !!id && CONVEX_ID.test(id);
  const targetUserId = !isOwnProfile && looksLikeId ? (id as Id<'users'>) : undefined;

  const otherProfile = useConvexQuery(
    api.users.getPublicProfile,
    isConvexConfigured && targetUserId ? { userId: targetUserId } : 'skip'
  );

  const isUserBlocked = useConvexQuery(
    api.blocks.isBlocked,
    isConvexConfigured && targetUserId ? { targetUserId } : 'skip'
  );

  const toggleBlock = useConvexMutation(api.blocks.toggleBlock);
  const reportUser = useConvexMutation(api.blocks.reportUser);
  const { confirm } = useActionSheet();
  const toast = useToast();

  const profile = isOwnProfile ? myProfile : otherProfile;
  const isLoading = isOwnProfile
    ? isLoadingMe
    : isConvexConfigured && !!targetUserId && otherProfile === undefined;

  const handleToggleBlock = async () => {
    if (!targetUserId) return;
    const currentlyBlocked = Boolean(isUserBlocked);
    const confirmed = await confirm({
      title: currentlyBlocked ? t('profile.unblockTitle') : t('profile.blockTitle'),
      message: currentlyBlocked ? t('profile.unblockMessage') : t('profile.blockMessage'),
      confirmLabel: currentlyBlocked ? t('profile.unblockAction') : t('profile.blockAction'),
      destructive: !currentlyBlocked,
    });
    if (!confirmed) return;
    try {
      await toggleBlock({ targetUserId });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        message: currentlyBlocked ? t('profile.unblockedToast') : t('profile.blockedToast'),
        icon: 'hand-left-outline',
      });
    } catch (error) {
      console.error('Error toggling block:', error);
      Alert.alert(t('common.error'), t('profile.actionError'));
    }
  };

  const handleReportUser = async () => {
    if (!targetUserId) return;
    const confirmed = await confirm({
      title: t('profile.reportTitle'),
      message: t('profile.reportMessage'),
      confirmLabel: t('profile.reportAction'),
      destructive: true,
    });
    if (!confirmed) return;
    try {
      const res = await reportUser({ targetUserId, reason: 'community_guidelines' });
      toast.show({
        message: res.alreadyReported ? t('profile.alreadyReported') : t('profile.reportedMessage'),
        icon: 'flag-outline',
      });
    } catch (error) {
      console.error('Error reporting user:', error);
      Alert.alert(t('common.error'), t('profile.actionError'));
    }
  };

  const meta = profile
    ? [profile.course, profile.campus ? CAMPUS_LABELS[profile.campus as Campus] : null]
        .filter(Boolean)
        .join(' · ')
    : '';
  const socials = socialEntries(profile?.socialLinks);
  const openEdit = () => {
    Haptics.selectionAsync();
    router.push('/edit-profile');
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: isOwnProfile ? t('profile.myProfile') : t('profile.title'),
          headerRight:
            isOwnProfile && profile
              ? () => (
                  <Pressable hitSlop={10} onPress={openEdit}>
                    <Text className="text-[17px]" style={{ color: brand.ink }}>
                      {t('profile.edit')}
                    </Text>
                  </Pressable>
                )
              : targetUserId && profile && knowsOwnIdentity
                ? () => (
                    // Denunciar e bloquear (App Store Guideline 1.2) ficam no menu "…".
                    <DropdownMenu.Root>
                      <DropdownMenu.Trigger>
                        <Pressable
                          hitSlop={10}
                          accessibilityLabel={t('profile.moreOptions')}
                          className="h-9 w-9 items-center justify-center">
                          <Ionicons
                            name="ellipsis-horizontal"
                            size={20}
                            color={colors.foreground}
                          />
                        </Pressable>
                      </DropdownMenu.Trigger>
                      <DropdownMenu.Content>
                        <DropdownMenu.Item key="report" onSelect={handleReportUser}>
                          <DropdownMenu.ItemTitle>
                            {t('profile.reportAction')}
                          </DropdownMenu.ItemTitle>
                          <DropdownMenu.ItemIcon ios={{ name: 'flag' }} />
                        </DropdownMenu.Item>
                        <DropdownMenu.Item
                          key="block"
                          destructive={!isUserBlocked}
                          onSelect={handleToggleBlock}>
                          <DropdownMenu.ItemTitle>
                            {isUserBlocked ? t('profile.unblockAction') : t('profile.blockAction')}
                          </DropdownMenu.ItemTitle>
                          <DropdownMenu.ItemIcon
                            ios={{ name: isUserBlocked ? 'hand.raised.slash' : 'hand.raised' }}
                          />
                        </DropdownMenu.Item>
                      </DropdownMenu.Content>
                    </DropdownMenu.Root>
                  )
                : undefined,
        }}
      />

      <Container scrollable className="px-4" contentClassName="pt-6 pb-10">
        {isLoading ? (
          <ProfileSkeleton />
        ) : !profile ? (
          <EmptyState title={t('profile.notFound')} subtitle={t('profile.notFoundSubtitle')}>
            {router.canGoBack() ? (
              <Button variant="tonal" className="mt-5" onPress={() => router.back()}>
                {t('common.back')}
              </Button>
            ) : null}
          </EmptyState>
        ) : (
          <View className="gap-8">
            <View className="items-center px-4">
              <UserAvatar
                name={profile.displayName}
                avatarUrl={profile.avatarUrl}
                size={96}
                verified={profile.badges.includes('verified_ufsc')}
              />
              <Text className="mt-4 text-center text-[28px] font-semibold leading-[34px]">
                {profile.displayName}
              </Text>
              {meta ? (
                <Text className="mt-1 text-center text-[15px] text-muted-foreground">{meta}</Text>
              ) : null}
              {profile.badges.length > 0 ? (
                <View className="mt-3 flex-row flex-wrap justify-center gap-1.5">
                  {profile.badges.map((badge) => (
                    <BadgePill key={badge} badge={badge} />
                  ))}
                </View>
              ) : null}
              {profile.bio ? (
                <Text className="mt-4 text-center text-[17px] leading-6">{profile.bio}</Text>
              ) : isOwnProfile ? (
                <Pressable hitSlop={8} onPress={openEdit} className="mt-4 active:opacity-60">
                  <Text className="text-center text-[15px]" style={{ color: brand.ink }}>
                    {t('profile.addBio')}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {socials.length > 0 ? (
              <View>
                <GroupLabel title={t('profile.socials')} />
                <Group>
                  {socials.map((item) => (
                    <Row
                      key={item.key}
                      title={item.label}
                      value={item.display}
                      leading={
                        <MaterialCommunityIcons name={item.icon} size={20} color={item.color} />
                      }
                      chevron
                      onPress={() => {
                        Haptics.selectionAsync();
                        openExternalUrl(item.url);
                      }}
                    />
                  ))}
                </Group>
              </View>
            ) : null}

            {isOwnProfile ? (
              <Group>
                <Row
                  title={t('settings.title')}
                  chevron
                  onPress={() => {
                    Haptics.selectionAsync();
                    router.push('/modal');
                  }}
                />
              </Group>
            ) : null}
          </View>
        )}
      </Container>
    </>
  );
};

/** Mesmo desenho do topo do perfil: avatar, nome e a linha de curso/campus. */
const ProfileSkeleton = () => (
  <SkeletonPulse className="items-center px-4">
    <SkeletonBlock width={96} height={96} radius={48} />
    <SkeletonBlock width="55%" height={28} radius={8} className="mt-4" />
    <SkeletonBlock width="40%" height={15} className="mt-2" />
  </SkeletonPulse>
);

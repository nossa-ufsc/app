import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Switch,
  TextInput,
  View,
} from 'react-native';
import { router, Stack } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useAction } from 'convex/react';
import { useTranslation } from 'react-i18next';
import { usePostHog } from 'posthog-react-native';

import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { Container } from '@/ui/container';
import { Text } from '@/ui/text';
import { Button } from '@/ui/button';
import { HeaderTextButton, plainHeaderItem } from '@/ui/header-text-button';
import { useConfirmDiscard } from '@/utils/use-confirm-discard';
import { useColorScheme } from '@/utils/use-color-scheme';
import { isConvexConfigured } from '@/utils/convex';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { useCommunitySessionMissing } from '@/utils/convex-auth';
import { CommunitySessionExpired } from '@/features/community/components/community-session-expired';
import { useMyProfile } from '../hooks/use-my-profile';
import { UserAvatar } from '../components/user-avatar';
import { uploadProfileAvatar } from '../utils/upload-avatar';
import { cleanSocialInput } from '../utils/social-links';
import { communityErrorMessage, moderationMessage } from '@/features/community/utils/community';

interface ProfileEditorProps {
  mode: 'setup' | 'edit';
}

export const ProfileEditor = ({ mode }: ProfileEditorProps) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { profile, isLoading, isAuthLoading, isRemote } = useMyProfile();
  const { user, setUser } = useEnvironmentStore();
  const updateProfile = useAction(api.users.updateProfile);
  const posthog = usePostHog();

  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [instagram, setInstagram] = useState('');
  const [twitter, setTwitter] = useState('');
  const [linkedin, setLinkedin] = useState('');
  const [github, setGithub] = useState('');
  const [lattes, setLattes] = useState('');
  const [showSocials, setShowSocials] = useState(true);
  const [showInClassmates, setShowInClassmates] = useState(true);
  const [localAvatarUri, setLocalAvatarUri] = useState<string | null>(null);
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Valores com que o formulário abriu, para saber se há algo a descartar no Cancelar.
  const initialValues = useRef('');
  const currentValues = JSON.stringify([
    displayName,
    bio,
    instagram,
    twitter,
    linkedin,
    github,
    lattes,
    showSocials,
    showInClassmates,
    localAvatarUri,
    removeAvatar,
  ]);
  const isDirty = initialized && currentValues !== initialValues.current;

  // Com Convex, só abre com o perfil do servidor: o fallback local não tem bio nem
  // redes, e salvar a partir dele apagaria o que já está lá.
  const canInitialize = !isConvexConfigured || isRemote;
  const waitingForServer = isConvexConfigured && !isRemote && !isLoading && !isAuthLoading;
  const sessionMissing = useCommunitySessionMissing();
  // Offline com token guardado, `users.me` fica carregando para sempre.
  const [loadTimedOut, setLoadTimedOut] = useState(false);
  useEffect(() => {
    if (initialized) return;
    const timer = setTimeout(() => setLoadTimedOut(true), 10_000);
    return () => clearTimeout(timer);
  }, [initialized]);
  const couldNotLoad = waitingForServer || loadTimedOut;

  useEffect(() => {
    if (initialized || isLoading || isAuthLoading || !profile || !canInitialize) return;
    setDisplayName(profile.displayName || user?.displayName || user?.name || '');
    setBio(profile.bio ?? '');
    setInstagram(profile.socialLinks?.instagram ?? '');
    setTwitter(profile.socialLinks?.twitter ?? '');
    setLinkedin(profile.socialLinks?.linkedin ?? '');
    setGithub(profile.socialLinks?.github ?? '');
    setLattes(profile.socialLinks?.lattes ?? '');
    setShowSocials(profile.privacy?.showSocials ?? true);
    setShowInClassmates(profile.privacy?.showInClassmates ?? true);
    initialValues.current = JSON.stringify([
      profile.displayName || user?.displayName || user?.name || '',
      profile.bio ?? '',
      profile.socialLinks?.instagram ?? '',
      profile.socialLinks?.twitter ?? '',
      profile.socialLinks?.linkedin ?? '',
      profile.socialLinks?.github ?? '',
      profile.socialLinks?.lattes ?? '',
      profile.privacy?.showSocials ?? true,
      profile.privacy?.showInClassmates ?? true,
      null,
      false,
    ]);
    setInitialized(true);
  }, [initialized, isLoading, isAuthLoading, profile, user, canInitialize]);

  // Só na edição: no cadastro inicial o fluxo segue com `replace`, sem "descartar".
  const { cancel: handleCancel, leave } = useConfirmDiscard(
    () => mode === 'edit' && isDirty && !isSaving
  );

  const previewAvatarUrl = removeAvatar ? null : (localAvatarUri ?? profile?.avatarUrl ?? null);

  const handlePickAvatar = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: 'images',
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });

    if (!result.canceled && result.assets[0]) {
      setLocalAvatarUri(result.assets[0].uri);
      setRemoveAvatar(false);
      Haptics.selectionAsync();
    }
  };

  // `push` (e não `replace`) para dar para voltar e editar o perfil depois de pular.
  const navigateAfterSetup = () => {
    router.push({
      pathname: '/manage-subjects',
      params: { fromOnboarding: 'true' },
    });
  };

  const handleSkip = async () => {
    Haptics.selectionAsync();
    if (isConvexConfigured) {
      updateProfile({ markProfileCompleted: true }).catch(() => {});
    }
    posthog.capture('profile_setup_completed', { skipped: true });
    navigateAfterSetup();
  };

  const handleSave = async () => {
    if (!initialized) return;
    const trimmedName = displayName.trim();
    if (trimmedName.length < 2) {
      Alert.alert(t('common.error'), t('profile.editor.nameTooShort'));
      return;
    }

    // Redes guardadas só como handle; o que não vira um handle válido é recusado aqui.
    const socialLinks = {
      instagram: cleanSocialInput('instagram', instagram),
      twitter: cleanSocialInput('twitter', twitter),
      linkedin: cleanSocialInput('linkedin', linkedin),
      github: cleanSocialInput('github', github),
      lattes: cleanSocialInput('lattes', lattes),
    };
    if (Object.values(socialLinks).some((value) => value === null)) {
      Alert.alert(t('common.error'), t('profile.editor.invalidSocial'));
      return;
    }

    setIsSaving(true);
    try {
      if (isConvexConfigured) {
        let avatar: { avatarStorageId?: Id<'_storage'>; avatarThumbStorageId?: Id<'_storage'> } =
          {};
        if (localAvatarUri) {
          avatar = await uploadProfileAvatar(localAvatarUri);
        }

        const result = await updateProfile({
          displayName: trimmedName,
          bio: bio.trim(),
          ...avatar,
          clearAvatar: removeAvatar && !localAvatarUri ? true : undefined,
          socialLinks: socialLinks as { [K in keyof typeof socialLinks]?: string },
          privacy: {
            showSocials,
            showInClassmates,
          },
          markProfileCompleted: mode === 'setup' ? true : undefined,
        });
        // Nome, bio e foto passam pela mesma moderação dos posts.
        if (!result.ok) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          Alert.alert(t('profile.editor.notSaved'), moderationMessage(t, result.moderation));
          return;
        }
      }

      if (user) {
        setUser({ ...user, displayName: trimmedName });
      }

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (mode === 'setup') {
        posthog.capture('profile_setup_completed', { skipped: false });
        navigateAfterSetup();
      } else {
        leave();
      }
    } catch (error) {
      console.error('Error updating profile:', error);
      Alert.alert(t('common.error'), communityErrorMessage(t, error));
    } finally {
      setIsSaving(false);
    }
  };

  const inputStyle = { backgroundColor: colors.card, color: colors.foreground };

  const cancelButton = (
    <HeaderTextButton label={t('common.cancel')} onPress={handleCancel} disabled={isSaving} />
  );
  const saveButton = (
    <HeaderTextButton
      label={t('common.save')}
      onPress={handleSave}
      disabled={!initialized}
      isLoading={isSaving}
    />
  );
  const skipButton = (
    <HeaderTextButton label={t('profile.setup.skip')} onPress={handleSkip} disabled={isSaving} />
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: mode === 'setup' ? t('profile.setup.title') : t('profile.editor.title'),
          headerLeft: mode === 'edit' ? () => cancelButton : undefined,
          headerRight: mode === 'edit' ? () => saveButton : () => skipButton,
          unstable_headerLeftItems:
            mode === 'edit' ? () => plainHeaderItem(cancelButton) : undefined,
          unstable_headerRightItems:
            mode === 'edit' ? () => plainHeaderItem(saveButton) : () => plainHeaderItem(skipButton),
        }}
      />

      {!initialized ? (
        <Container>
          <View className="flex-1 items-center justify-center px-8 pb-24">
            {sessionMissing ? (
              <View className="self-stretch">
                <CommunitySessionExpired />
              </View>
            ) : couldNotLoad ? (
              <Text className="text-center text-[15px] leading-5 text-muted-foreground">
                {t('profile.editor.loadFailed')}
              </Text>
            ) : (
              <ActivityIndicator color={colors.grey} accessibilityLabel={t('common.loading')} />
            )}
          </View>
        </Container>
      ) : (
        <Container>
          <ScrollView
            className="flex-1 px-4"
            contentContainerClassName="pt-4 pb-12"
            contentInsetAdjustmentBehavior="automatic"
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            automaticallyAdjustKeyboardInsets
            showsVerticalScrollIndicator={false}>
            {mode === 'setup' && (
              <View className="mb-5">
                <Text variant="title2" className="mb-1 font-bold">
                  {t('profile.setup.headline')}
                </Text>
                <Text variant="subhead" color="tertiary">
                  {t('profile.setup.subtitle')}
                </Text>
              </View>
            )}

            {/* Avatar */}
            <View className="mb-6 items-center">
              <Pressable onPress={handlePickAvatar} className="relative active:opacity-80">
                <UserAvatar
                  name={displayName || user?.name || 'UFSC'}
                  avatarUrl={previewAvatarUrl}
                  size={96}
                  verified
                />
                <View className="absolute bottom-0 right-0 h-8 w-8 items-center justify-center rounded-full border-2 border-background bg-foreground">
                  <Ionicons name="camera" size={16} color={colors.background} />
                </View>
              </Pressable>

              <View className="mt-3 flex-row gap-4">
                <Pressable onPress={handlePickAvatar}>
                  <Text variant="footnote" color="primary" className="font-medium">
                    {previewAvatarUrl
                      ? t('profile.editor.changePhoto')
                      : t('profile.editor.addPhoto')}
                  </Text>
                </Pressable>
                {previewAvatarUrl && (
                  <Pressable
                    onPress={() => {
                      setLocalAvatarUri(null);
                      setRemoveAvatar(true);
                    }}>
                    <Text variant="footnote" className="font-medium text-destructive">
                      {t('common.remove')}
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>

            {/* Informações básicas */}
            <Text variant="footnote" color="tertiary" className="mb-2 px-1 uppercase">
              {t('profile.editor.basicSection')}
            </Text>
            <View className="mb-5 gap-3">
              <View>
                <Text variant="caption1" color="tertiary" className="mb-1 ml-1">
                  {t('profile.editor.displayName')}
                </Text>
                <TextInput
                  value={displayName}
                  onChangeText={setDisplayName}
                  placeholder={t('profile.editor.displayNamePlaceholder')}
                  placeholderTextColor={colors.grey3}
                  maxLength={60}
                  style={inputStyle}
                  className="rounded-xl px-4 py-3 text-[16px]"
                />
              </View>

              <View>
                <Text variant="caption1" color="tertiary" className="mb-1 ml-1">
                  {t('profile.editor.course')}
                </Text>
                <View style={inputStyle} className="rounded-xl px-4 py-3">
                  <Text className="text-[16px]" color={profile?.course ? 'primary' : 'tertiary'}>
                    {profile?.course ?? t('profile.editor.courseMissing')}
                  </Text>
                </View>
                <Text variant="caption2" color="tertiary" className="ml-1 mt-1">
                  {t('profile.editor.courseFromEnrollment')}
                </Text>
              </View>

              <View>
                <View className="mb-1 ml-1 flex-row items-center justify-between">
                  <Text variant="caption1" color="tertiary">
                    {t('profile.editor.bio')}
                  </Text>
                  <Text variant="caption2" color="tertiary">
                    {bio.length}/240
                  </Text>
                </View>
                <TextInput
                  value={bio}
                  onChangeText={setBio}
                  placeholder={t('profile.editor.bioPlaceholder')}
                  placeholderTextColor={colors.grey3}
                  maxLength={240}
                  multiline
                  numberOfLines={3}
                  textAlignVertical="top"
                  style={inputStyle}
                  className="min-h-[88px] rounded-xl px-4 py-3 text-[16px]"
                />
              </View>
            </View>

            {/* Redes sociais opcionais */}
            <Text variant="footnote" color="tertiary" className="mb-2 px-1 uppercase">
              {t('profile.editor.socialsSection')}
            </Text>
            <View className="mb-5 overflow-hidden rounded-2xl bg-card">
              {[
                {
                  key: 'instagram',
                  icon: 'instagram' as const,
                  color: '#E1306C',
                  value: instagram,
                  onChange: setInstagram,
                  placeholder: t('profile.editor.placeholders.instagram'),
                },
                {
                  key: 'twitter',
                  icon: 'twitter' as const,
                  color: '#1DA1F2',
                  value: twitter,
                  onChange: setTwitter,
                  placeholder: t('profile.editor.placeholders.twitter'),
                },
                {
                  key: 'linkedin',
                  icon: 'linkedin' as const,
                  color: '#0A66C2',
                  value: linkedin,
                  onChange: setLinkedin,
                  placeholder: t('profile.editor.placeholders.linkedin'),
                },
                {
                  key: 'github',
                  icon: 'github' as const,
                  color: '#6E7681',
                  value: github,
                  onChange: setGithub,
                  placeholder: t('profile.editor.placeholders.github'),
                },
                {
                  key: 'lattes',
                  icon: 'school-outline' as const,
                  color: '#059669',
                  value: lattes,
                  onChange: setLattes,
                  placeholder: 'lattes.cnpq.br/...',
                },
              ].map((field, index, arr) => (
                <View
                  key={field.key}
                  className={`flex-row items-center gap-3 px-4 py-2.5 ${
                    index < arr.length - 1 ? 'border-b border-border' : ''
                  }`}>
                  <MaterialCommunityIcons name={field.icon} size={20} color={field.color} />
                  <TextInput
                    value={field.value}
                    onChangeText={field.onChange}
                    placeholder={field.placeholder}
                    placeholderTextColor={colors.grey3}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={{ color: colors.foreground }}
                    className="flex-1 py-1 text-[15px]"
                  />
                </View>
              ))}
            </View>

            {/* Privacidade */}
            <Text variant="footnote" color="tertiary" className="mb-2 px-1 uppercase">
              {t('profile.editor.privacySection')}
            </Text>
            <View className="mb-4 overflow-hidden rounded-2xl bg-card">
              <View className="flex-row items-center justify-between border-b border-border px-4 py-3.5">
                <View className="flex-1 pr-3">
                  <Text variant="body">{t('profile.editor.showSocials')}</Text>
                  <Text variant="caption1" color="tertiary">
                    {t('profile.editor.showSocialsHint')}
                  </Text>
                </View>
                <Switch
                  value={showSocials}
                  onValueChange={setShowSocials}
                  trackColor={{ false: colors.grey, true: colors.primary }}
                />
              </View>

              <View className="flex-row items-center justify-between px-4 py-3.5">
                <View className="flex-1 pr-3">
                  <Text variant="body">{t('profile.editor.showInClassmates')}</Text>
                  <Text variant="caption1" color="tertiary">
                    {t('profile.editor.showInClassmatesHint')}
                  </Text>
                </View>
                <Switch
                  value={showInClassmates}
                  onValueChange={setShowInClassmates}
                  trackColor={{ false: colors.grey, true: colors.primary }}
                />
              </View>
            </View>

            <View className="mb-6 flex-row items-start gap-2 rounded-xl bg-card px-3.5 py-3">
              <Ionicons name="lock-closed-outline" size={16} color={colors.grey} />
              <Text variant="caption1" color="tertiary" className="flex-1 leading-4">
                {t('profile.editor.enrollmentPrivateNotice')}
              </Text>
            </View>

            {mode === 'setup' && (
              <Button
                variant="primary"
                size="lg"
                onPress={handleSave}
                isLoading={isSaving}
                disabled={isSaving}>
                {t('profile.setup.continue')}
              </Button>
            )}
          </ScrollView>
        </Container>
      )}
    </>
  );
};

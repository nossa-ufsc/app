import { useCAGRLogin } from '@/features/onboarding/hooks/use-cagr-login';
import { UnifiedAuthModal } from '@/features/moodle/components/unified-auth-modal';
import { Container } from '@/ui/container';
import { Text } from '@/ui/text';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Platform,
  View,
  TouchableOpacity,
  Switch,
  Alert,
  Linking,
  ActivityIndicator,
} from 'react-native';
import { useActionSheet } from '@/ui/action-sheet';
import { useToast } from '@/ui/toast';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { SupportedLanguage } from '@/utils/i18n';
import { useColorScheme } from '@/utils/use-color-scheme';
import { Campus } from '@/types';
import { CAMPUS_LABELS } from '../utils/const';
import { useSemesterPlan } from '@/features/calendar/hooks/use-semester-plan';
import { useRebuildSchedule } from '@/utils/use-rebuild-schedule';
import { cancelAllLocalReminders, rescheduleAllLocalReminders } from '@/utils/local-reminders';
import { useMyProfile } from '@/features/profile/hooks/use-my-profile';
import { UserAvatar } from '@/features/profile/components/user-avatar';
import { useMutation as useConvexMutation } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { isConvexConfigured } from '@/utils/convex';
import { cn } from '@/utils/cn';
import { useNotificationPermission } from '@/utils/use-notification-permission';
import * as WebBrowser from 'expo-web-browser';

const GITHUB_REPO_URL = 'https://github.com/nossa-ufsc/app';
const GITHUB_ISSUES_URL = 'https://github.com/nossa-ufsc/app/issues/new/choose';
const PRIVACY_POLICY_URL = 'https://nossa-ufsc.github.io/app/privacidade/';
const TERMS_URL = 'https://nossa-ufsc.github.io/app/termos/';

export const SettingsModal = () => {
  const { t } = useTranslation();
  const { handleLogout, reloadSubjects, unifiedAuth } = useCAGRLogin();
  const { colors } = useColorScheme();
  const { show: showActionSheet, confirm } = useActionSheet();
  const toast = useToast();
  const {
    semesterDuration,
    setSemesterDuration,
    subjects,
    notificationDelay,
    setNotificationDelay,
    notificationsEnabled,
    setNotificationsEnabled,
    campus,
    homeCampus,
    setCampus,
    language,
    setLanguage,
    isGuest,
    user,
  } = useEnvironmentStore();
  const permission = useNotificationPermission();
  const { rebuild } = useRebuildSchedule();
  const semesterPlan = useSemesterPlan();
  const { profile } = useMyProfile();
  const deleteAccount = useConvexMutation(api.users.deleteAccount);
  // Só existe no perfil do servidor (convidado e modo offline não têm push da comunidade).
  const pushPrefs = profile && 'pushPrefs' in profile ? profile.pushPrefs : null;
  const canDeleteAccount = !isGuest && isConvexConfigured;
  const showManageSchedule = !isGuest && user?.cagrLinked !== false;
  /** Texto do overlay enquanto algo assíncrono roda (grade, logout, exclusão). */
  const [busyLabel, setBusyLabel] = useState<string | null>(null);

  // Com calendário acadêmico oficial para o semestre × campus, a duração vem dele e
  // a linha "Semestre" nem aparece. Sem calendário (semestre ainda não publicado,
  // campus não escolhido), vale a duração manual de sempre.
  const isOfficial = semesterPlan.source === 'official';

  const handleSemesterDuration = () => {
    if (isOfficial) return;
    const weekOptions = [15, 16, 17, 18];
    showActionSheet({
      title: t('settings.semesterDurationTitle'),
      actions: weekOptions.map((weeks) => ({
        label: t('settings.weeks', { count: weeks }),
        selected: semesterDuration === weeks,
        onPress: async () => {
          setSemesterDuration(weeks);
          // A duração mudou: regenera aulas e notificações.
          if (subjects?.length) {
            try {
              await rebuild(subjects);
            } catch (error) {
              console.error('Error rebuilding schedule after semester change:', error);
            }
          }
        },
      })),
    });
  };

  // Só muda o que aparece no aparelho. O campus de vínculo vem do CAGR e não se troca aqui.
  const handleCampusChange = () => {
    showActionSheet({
      title: t('settings.campusTitle'),
      message: homeCampus
        ? t('settings.campusViewMessage', { campus: CAMPUS_LABELS[homeCampus] })
        : undefined,
      actions: Object.values(Campus).map((nextCampus) => ({
        label:
          nextCampus === homeCampus
            ? t('settings.campusHomeOption', { campus: CAMPUS_LABELS[nextCampus] })
            : CAMPUS_LABELS[nextCampus],
        selected: campus === nextCampus,
        onPress: () => setCampus(nextCampus),
      })),
    });
  };

  const handleNotificationDelay = () => {
    const minuteOptions = [5, 10, 15, 30];
    showActionSheet({
      title: t('settings.notificationDelayTitle'),
      actions: minuteOptions.map((minutes) => ({
        label: t('settings.minutes', { count: minutes }),
        selected: notificationDelay === minutes,
        onPress: async () => {
          setNotificationDelay(minutes);
          // Só os lembretes locais: não precisa consultar o CAGR nem abrir o login do CAS.
          await rescheduleAllLocalReminders();
        },
      })),
    });
  };

  const handleLanguageChange = () => {
    const languageOptions: { value: SupportedLanguage | null; label: string }[] = [
      { value: 'pt-BR', label: t('settings.languageOptions.ptBR') },
      { value: 'en-US', label: t('settings.languageOptions.enUS') },
      { value: 'es', label: t('settings.languageOptions.es') },
      { value: null, label: t('settings.languageOptions.system') },
    ];
    showActionSheet({
      title: t('settings.language'),
      actions: languageOptions.map((option) => ({
        label: option.label,
        selected: (language ?? null) === option.value,
        onPress: () => setLanguage(option.value),
      })),
    });
  };

  const handleNotificationsToggle = async (value: boolean) => {
    setNotificationsEnabled(value);
    // Os agendadores leem o store: o set precisa vir antes.
    if (value) {
      await rescheduleAllLocalReminders();
    } else {
      await cancelAllLocalReminders();
    }
  };

  const handleReloadSchedule = async () => {
    const confirmed = await confirm({
      title: t('settings.reloadScheduleTitle'),
      message: t('settings.reloadScheduleMessage'),
      confirmLabel: t('settings.reload'),
      destructive: true,
    });
    if (!confirmed) return;
    setBusyLabel(t('settings.reloadingSchedule'));
    try {
      await reloadSubjects();
      toast.show({ message: t('settings.reloadSuccessMessage'), icon: 'checkmark-circle' });
    } catch (error) {
      const cancelledByUser =
        error instanceof Error && (error as Error & { cancelledByUser?: boolean }).cancelledByUser;
      if (!cancelledByUser) {
        Alert.alert(t('common.error'), t('settings.reloadErrorMessage'));
      }
    } finally {
      setBusyLabel(null);
    }
  };

  const handleScheduleActions = () => {
    showActionSheet({
      title: t('settings.manageScheduleTitle'),
      actions: [
        {
          label: t('settings.reloadSchedule'),
          icon: 'refresh',
          onPress: handleReloadSchedule,
        },
      ],
    });
  };

  const confirmLogout = async () => {
    const confirmed = await confirm({
      title: t('settings.logoutTitle'),
      message: t('settings.logoutMessage'),
      confirmLabel: t('settings.logoutConfirm'),
      destructive: true,
    });
    if (!confirmed) return;
    // Sem reset no fim: ao terminar a tela sai junto com o resto do app.
    setBusyLabel(t('settings.loggingOut'));
    await handleLogout();
  };

  /** Exclusão definitiva (exigência das lojas): apaga no servidor e sai da conta no aparelho. */
  const confirmDeleteAccount = async () => {
    const confirmed = await confirm({
      title: t('settings.deleteAccountTitle'),
      message: t('settings.deleteAccountMessage'),
      confirmLabel: t('settings.deleteAccountConfirm'),
      destructive: true,
    });
    if (!confirmed) return;
    setBusyLabel(t('settings.deletingAccount'));
    try {
      await deleteAccount({});
    } catch {
      setBusyLabel(null);
      Alert.alert(t('common.error'), t('settings.deleteAccountError'));
      return;
    }
    await handleLogout();
  };

  return (
    <>
      <StatusBar style={Platform.OS === 'ios' ? 'light' : 'auto'} />
      {busyLabel && (
        <View className="absolute inset-0 z-50 items-center justify-center bg-black/40">
          <View className="items-center rounded-2xl bg-card px-8 py-6">
            <ActivityIndicator size="large" />
            <Text variant="subhead" className="mt-3">
              {busyLabel}
            </Text>
          </View>
        </View>
      )}
      <Container scrollable edges={['right', 'left']}>
        {profile && (
          <TouchableOpacity
            onPress={() => router.push('/profile/me')}
            className="mb-6 flex-row items-center gap-3.5 rounded-2xl bg-card p-4">
            <UserAvatar
              name={profile.displayName}
              avatarUrl={profile.avatarUrl}
              size={54}
              verified={profile.badges.includes('verified_ufsc')}
            />
            <View className="flex-1">
              <Text variant="heading" className="font-semibold" numberOfLines={1}>
                {profile.displayName}
              </Text>
              <Text variant="footnote" color="tertiary" numberOfLines={1}>
                {[profile.course, profile.campus ? CAMPUS_LABELS[profile.campus as Campus] : null]
                  .filter(Boolean)
                  .join(' · ') || t('profile.viewProfile')}
              </Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={22} color={colors.grey} />
          </TouchableOpacity>
        )}

        <Text variant="footnote" className="mb-2 px-2 text-gray-500">
          {t('settings.sections.general')}
        </Text>
        <View className="mb-6 rounded-lg bg-card">
          {!isOfficial && (
            <TouchableOpacity
              onPress={handleSemesterDuration}
              className="flex-row items-center justify-between border-b border-gray-400/20 px-4 py-3 dark:border-gray-200/10">
              <View className="flex-row items-center gap-3">
                <View className="h-8 w-8 items-center justify-center rounded-md bg-purple-400 shadow-xs">
                  <MaterialCommunityIcons name="calendar-clock" size={24} color="white" />
                </View>
                <Text variant="body">{t('settings.semester')}</Text>
              </View>
              <View className="flex-row items-center">
                <Text variant="subhead" color="primary" className="mr-2">
                  {t('settings.weeks', { count: semesterDuration })}
                </Text>
                <MaterialCommunityIcons name="chevron-right" size={20} color={colors.grey} />
              </View>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            onPress={handleCampusChange}
            className="flex-row items-center justify-between border-b border-gray-400/20 px-4 py-3 dark:border-gray-200/10">
            <View className="flex-row items-center gap-3">
              <View className="h-8 w-8 items-center justify-center rounded-md bg-purple-400/80 shadow-xs">
                <MaterialCommunityIcons name="school" size={24} color="white" />
              </View>
              <Text variant="body">{t('settings.campus')}</Text>
            </View>
            <View className="flex-row items-center">
              <Text variant="subhead" color="primary" className="mr-2">
                {CAMPUS_LABELS[campus!]}
              </Text>
              <MaterialCommunityIcons name="chevron-right" size={20} color={colors.grey} />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handleLanguageChange}
            className="flex-row items-center justify-between px-4 py-3">
            <View className="flex-row items-center gap-3">
              <View className="h-8 w-8 items-center justify-center rounded-md bg-purple-400/60 shadow-xs">
                <MaterialCommunityIcons name="translate" size={24} color="white" />
              </View>
              <Text variant="body">{t('settings.language')}</Text>
            </View>
            <View className="flex-row items-center">
              <Text variant="subhead" color="primary" className="mr-2">
                {language === 'pt-BR'
                  ? t('settings.languageOptions.ptBR')
                  : language === 'en-US'
                    ? t('settings.languageOptions.enUS')
                    : language === 'es'
                      ? t('settings.languageOptions.es')
                      : t('settings.languageOptions.system')}
              </Text>
              <MaterialCommunityIcons name="chevron-right" size={20} color={colors.grey} />
            </View>
          </TouchableOpacity>
        </View>

        <Text variant="footnote" className="mb-2 px-2 text-gray-500">
          {t('settings.sections.notifications')}
        </Text>
        <View className="mb-6 rounded-lg bg-card">
          <View className="flex-row items-center justify-between border-b border-gray-400/20 px-4 py-3 dark:border-gray-200/10">
            <View className="flex-row items-center gap-3">
              <View className="h-8 w-8 items-center justify-center rounded-md bg-red-400 shadow-xs">
                <MaterialCommunityIcons name="bell-ring" size={24} color="white" />
              </View>
              <Text variant="body">{t('settings.notifications')}</Text>
            </View>
            <Switch
              value={notificationsEnabled}
              onValueChange={handleNotificationsToggle}
              trackColor={{ false: colors.grey, true: colors.primary }}
            />
          </View>

          {notificationsEnabled && permission.blocked ? (
            <View className="border-b border-gray-400/20 px-4 py-3 dark:border-gray-200/10">
              <Text variant="subhead" color="tertiary">
                {t('settings.notificationsBlocked')}
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={permission.fix}
                hitSlop={8}
                className="mt-2 self-start">
                <Text variant="subhead" className="font-semibold text-primary">
                  {permission.canAskAgain
                    ? t('settings.notificationsAllow')
                    : t('settings.notificationsOpenSettings')}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {notificationsEnabled && (
            <TouchableOpacity
              onPress={handleNotificationDelay}
              className={cn(
                'flex-row items-center justify-between px-4 py-3',
                pushPrefs && 'border-b border-gray-400/20 dark:border-gray-200/10'
              )}>
              <View className="flex-row items-center gap-3">
                <View className="h-8 w-8 items-center justify-center rounded-md bg-red-400/80 shadow-xs">
                  <MaterialCommunityIcons name="clock-time-four" size={24} color="white" />
                </View>
                <Text variant="body">{t('settings.notificationDelay')}</Text>
              </View>
              <View className="flex-row items-center">
                <Text variant="subhead" color="primary" className="mr-2">
                  {t('settings.minutes', { count: notificationDelay })}
                </Text>
                <MaterialCommunityIcons name="chevron-right" size={20} color={colors.grey} />
              </View>
            </TouchableOpacity>
          )}

          {notificationsEnabled && pushPrefs && (
            <TouchableOpacity
              onPress={() => router.push('/notification-preferences')}
              className="flex-row items-center justify-between px-4 py-3">
              <View className="flex-row items-center gap-3">
                <View className="h-8 w-8 items-center justify-center rounded-md bg-red-400/60 shadow-xs">
                  <MaterialCommunityIcons name="forum" size={22} color="white" />
                </View>
                <Text variant="body">{t('settings.communityNotifications')}</Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={20} color={colors.grey} />
            </TouchableOpacity>
          )}
        </View>

        <Text variant="footnote" className="mb-2 px-2 text-gray-500">
          {t('settings.sections.user')}
        </Text>
        <View className="mb-6 rounded-lg bg-card">
          <TouchableOpacity
            onPress={() => router.push('/customize')}
            className="flex-row items-center justify-between border-b border-gray-400/20 px-4 py-3 dark:border-gray-200/10">
            <View className="flex-1 flex-row items-center gap-3">
              <View className="h-8 w-8 items-center justify-center rounded-md bg-blue-400/60 shadow-xs">
                <MaterialCommunityIcons name="palette" size={22} color="white" />
              </View>
              <Text variant="body" className="flex-1">
                {t('settings.customize')}
              </Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={20} color={colors.grey} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push('/manage-subjects')}
            className={cn(
              'flex-row items-center justify-between px-4 py-3',
              showManageSchedule && 'border-b border-gray-400/20 dark:border-gray-200/10'
            )}>
            <View className="flex-row items-center gap-3">
              <View className="h-8 w-8 items-center justify-center rounded-md bg-blue-400/80 shadow-xs">
                <MaterialCommunityIcons name="pencil" size={24} color="white" />
              </View>
              <Text variant="body">{t('settings.editSubjects')}</Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={20} color={colors.grey} />
          </TouchableOpacity>

          {/* Recarregar a grade só faz sentido para quem tem grade no CAGR. */}
          {showManageSchedule && (
            <TouchableOpacity
              onPress={handleScheduleActions}
              className="flex-row items-center justify-between px-4 py-3">
              <View className="flex-row items-center gap-3">
                <View className="h-8 w-8 items-center justify-center rounded-md bg-blue-400 shadow-xs">
                  <MaterialCommunityIcons name="timetable" size={24} color="white" />
                </View>
                <Text variant="body">{t('settings.manageSchedule')}</Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={20} color={colors.grey} />
            </TouchableOpacity>
          )}
        </View>

        <Text variant="footnote" className="mb-2 px-2 text-gray-500">
          {t('settings.sections.community')}
        </Text>
        <View className="mb-6 rounded-lg bg-card">
          <TouchableOpacity
            onPress={() => Linking.openURL(GITHUB_REPO_URL)}
            className="flex-row items-center justify-between border-b border-gray-400/20 px-4 py-3 dark:border-gray-200/10">
            <View className="flex-row items-center gap-3">
              <View className="h-8 w-8 items-center justify-center rounded-md bg-gray-800 shadow-xs">
                <MaterialCommunityIcons name="github" size={24} color="white" />
              </View>
              <Text variant="body">{t('profile.openSource.github')}</Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={20} color={colors.grey} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => Linking.openURL(GITHUB_ISSUES_URL)}
            className="flex-row items-center justify-between border-b border-gray-400/20 px-4 py-3 dark:border-gray-200/10">
            <View className="flex-row items-center gap-3">
              <View className="h-8 w-8 items-center justify-center rounded-md bg-amber-500 shadow-xs">
                <MaterialCommunityIcons name="lightbulb-on" size={22} color="white" />
              </View>
              <Text variant="body">{t('profile.openSource.suggest')}</Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={20} color={colors.grey} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() =>
              Linking.openURL('mailto:gmedeirosferraz@me.com?subject=Aplicativo%20Nossa%20UFSC')
            }
            className="flex-row items-center justify-between px-4 py-3">
            <View className="flex-row items-center gap-3">
              <View className="h-8 w-8 items-center justify-center rounded-md bg-gray-700/80 shadow-xs">
                <MaterialCommunityIcons name="email" size={24} color="white" />
              </View>
              <Text variant="body">{t('settings.contact')}</Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={20} color={colors.grey} />
          </TouchableOpacity>
        </View>

        <Text variant="footnote" className="mb-2 px-2 text-gray-500">
          {t('settings.sections.legal')}
        </Text>
        <View className="mb-6 rounded-lg bg-card">
          <TouchableOpacity
            onPress={() => WebBrowser.openBrowserAsync(PRIVACY_POLICY_URL)}
            className="flex-row items-center justify-between border-b border-gray-400/20 px-4 py-3 dark:border-gray-200/10">
            <View className="flex-row items-center gap-3">
              <View className="h-8 w-8 items-center justify-center rounded-md bg-blue-600 shadow-xs">
                <MaterialCommunityIcons name="shield-lock" size={22} color="white" />
              </View>
              <Text variant="body">{t('settings.privacyPolicy')}</Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={20} color={colors.grey} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => WebBrowser.openBrowserAsync(TERMS_URL)}
            className="flex-row items-center justify-between px-4 py-3">
            <View className="flex-row items-center gap-3">
              <View className="h-8 w-8 items-center justify-center rounded-md bg-gray-500 shadow-xs">
                <MaterialCommunityIcons name="file-document" size={22} color="white" />
              </View>
              <Text variant="body">{t('settings.termsOfUse')}</Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={20} color={colors.grey} />
          </TouchableOpacity>
        </View>

        <Text variant="footnote" className="mb-2 px-2 text-gray-500">
          {t('settings.sections.account')}
        </Text>
        <View className="mb-6 rounded-lg bg-card">
          <TouchableOpacity
            onPress={confirmLogout}
            className={cn(
              'flex-row items-center justify-between px-4 py-3',
              canDeleteAccount && 'border-b border-gray-400/20 dark:border-gray-200/10'
            )}>
            <View className="flex-row items-center gap-3">
              <View className="h-8 w-8 items-center justify-center rounded-md bg-red-500 shadow-xs">
                <MaterialCommunityIcons name="logout" size={24} color="white" />
              </View>
              <Text variant="body">{t('settings.logout')}</Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={20} color={colors.grey} />
          </TouchableOpacity>

          {canDeleteAccount && (
            <TouchableOpacity
              onPress={confirmDeleteAccount}
              className="flex-row items-center justify-between px-4 py-3">
              <View className="flex-row items-center gap-3">
                <View className="h-8 w-8 items-center justify-center rounded-md bg-red-700 shadow-xs">
                  <MaterialCommunityIcons name="account-remove" size={24} color="white" />
                </View>
                <Text variant="body" className="text-destructive">
                  {t('settings.deleteAccount')}
                </Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={20} color={colors.grey} />
            </TouchableOpacity>
          )}
        </View>
      </Container>
      <UnifiedAuthModal {...unifiedAuth} />
    </>
  );
};

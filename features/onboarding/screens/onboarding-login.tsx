import { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';

import { Text } from '@/ui/text';
import { Button } from '@/ui/button';
import { useColorScheme } from '@/utils/use-color-scheme';
import { cn } from '@/utils/cn';
import {
  ONBOARDING_MAX_WIDTH,
  OnboardingFooter,
  PrimaryAction,
} from '../components/primary-action';
import { Wordmark } from './onboarding-initial';
import { useCAGRLogin } from '@/features/onboarding/hooks/use-cagr-login';
import { UnifiedAuthModal } from '@/features/moodle/components/unified-auth-modal';
import { router } from 'expo-router';
import { useEnvironmentStore } from '@/utils/use-environment-store';

type Point = {
  icon: 'download-outline' | 'chatbubbles-outline' | 'lock-closed-outline';
  label: string;
};

export const OnboardingLoginScreen = ({ onBack }: { onBack?: () => void }) => {
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const { handleLogin, handleReviewerLogin, isLoading, unifiedAuth } = useCAGRLogin();
  const { setIsGuest } = useEnvironmentStore();

  // Acesso discreto para revisão da App Store / Google Play (5 toques no ícone).
  const [tapCount, setTapCount] = useState(0);
  const [reviewerModalOpen, setReviewerModalOpen] = useState(false);
  const [reviewCode, setReviewCode] = useState('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);

  const points: Point[] = [
    { icon: 'download-outline', label: t('onboarding.login.point1') },
    { icon: 'chatbubbles-outline', label: t('onboarding.login.point2') },
    { icon: 'lock-closed-outline', label: t('onboarding.login.point3') },
  ];

  const handleHeroTap = () => {
    const next = tapCount + 1;
    if (next >= 5) {
      setTapCount(0);
      setReviewerModalOpen(true);
    } else {
      setTapCount(next);
    }
  };

  const submitReviewerCode = async () => {
    if (!reviewCode.trim()) return;
    setIsSubmittingReview(true);
    try {
      await handleReviewerLogin(reviewCode);
      setReviewerModalOpen(false);
      setReviewCode('');
    } catch {
      Alert.alert(t('common.error'), t('onboarding.login.invalidReviewCode'));
    } finally {
      setIsSubmittingReview(false);
    }
  };

  return (
    <View className="flex-1 bg-background">
      <View className="h-12 flex-row items-center px-3">
        {onBack && (
          <Pressable
            onPress={onBack}
            hitSlop={10}
            accessibilityLabel={t('common.back')}
            className="h-10 w-10 items-center justify-center">
            <Ionicons name="chevron-back" size={24} color={colors.foreground} />
          </Pressable>
        )}
      </View>

      <ScrollView
        className="flex-1"
        contentContainerClassName="w-full self-center px-6 pb-6 pt-4"
        contentContainerStyle={{ maxWidth: ONBOARDING_MAX_WIDTH + 48 }}>
        {/* 5 toques no logotipo abrem o acesso de revisão das lojas */}
        <Pressable onPress={handleHeroTap} className="mb-6 self-start">
          <Wordmark height={28} />
        </Pressable>

        <Text className="text-[28px] font-semibold leading-[34px]">
          {t('onboarding.login.title')}
        </Text>
        <Text className="mt-2 text-[17px] leading-6 text-muted-foreground">
          {t('onboarding.login.subtitle')}
        </Text>

        <View className="mt-8 overflow-hidden rounded-2xl border border-border bg-card">
          {points.map((point, idx) => (
            <View
              key={point.icon}
              className={cn(
                'min-h-14 flex-row items-center gap-3 px-4 py-3',
                idx < points.length - 1 && 'border-b border-border'
              )}>
              <Ionicons name={point.icon} size={18} color={colors.grey} />
              <Text className="flex-1 text-[15px] leading-5">{point.label}</Text>
            </View>
          ))}
        </View>
      </ScrollView>

      <OnboardingFooter className="gap-3">
        <Text className="text-center text-[13px] leading-[18px] text-muted-foreground">
          {t('onboarding.login.mandatoryNotice')}
        </Text>
        <PrimaryAction
          label={t('onboarding.login.enter')}
          isLoading={isLoading}
          onPress={() => {
            handleLogin({
              onSuccess: () => {
                router.replace('/(app)/(tabs)/(home)');
              },
            }).catch(() => {
              Alert.alert(t('cagrLogin.loginFailedTitle'), t('cagrLogin.loginFailedMessage'));
            });
          }}
        />

        {__DEV__ && (
          <Pressable
            disabled={isLoading}
            onPress={() => {
              handleLogin({
                onSuccess: () => {
                  setIsGuest(true);
                  router.replace('/profile-setup');
                },
                isGuest: true,
              }).catch(() => {
                Alert.alert(t('cagrLogin.loginFailedTitle'), t('cagrLogin.loginFailedMessage'));
              });
            }}
            className="items-center py-1">
            <Text className="text-[13px] text-muted-foreground underline">
              {t('onboarding.login.devQuickLogin')}
            </Text>
          </Pressable>
        )}
      </OnboardingFooter>

      <Modal
        visible={reviewerModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setReviewerModalOpen(false)}>
        <View className="flex-1 items-center justify-center bg-black/60 px-6">
          <View className="w-full max-w-sm rounded-2xl bg-card p-5">
            <Text variant="title3" className="mb-1 font-semibold">
              {t('onboarding.login.reviewerTitle')}
            </Text>
            <Text variant="footnote" color="tertiary" className="mb-4">
              {t('onboarding.login.reviewerSubtitle')}
            </Text>
            <TextInput
              value={reviewCode}
              onChangeText={setReviewCode}
              placeholder={t('onboarding.login.reviewerPlaceholder')}
              placeholderTextColor={colors.grey3}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              className="mb-4 rounded-xl border border-border bg-background px-4 py-3 text-foreground"
            />
            <View className="flex-row gap-2">
              <Button
                variant="secondary"
                className="flex-1"
                onPress={() => setReviewerModalOpen(false)}
                disabled={isSubmittingReview}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                className="flex-1"
                onPress={submitReviewerCode}
                isLoading={isSubmittingReview}
                disabled={isSubmittingReview || !reviewCode.trim()}>
                {t('onboarding.login.reviewerSubmit')}
              </Button>
            </View>
          </View>
        </View>
      </Modal>
      <UnifiedAuthModal {...unifiedAuth} />
    </View>
  );
};

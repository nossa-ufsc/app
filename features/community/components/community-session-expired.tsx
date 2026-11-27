import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/button';
import { Text } from '@/ui/text';
import { useCAGRLogin } from '@/features/onboarding/hooks/use-cagr-login';
import { UnifiedAuthModal } from '@/features/moodle/components/unified-auth-modal';

/** Sessão da comunidade vencida ou revogada com o app ainda logado. */
export const CommunitySessionExpired = () => {
  const { t } = useTranslation();
  const { reconnectCommunitySession, isLoading, unifiedAuth } = useCAGRLogin();

  return (
    <View className="rounded-xl bg-card px-4 py-3" style={{ borderCurve: 'continuous' }}>
      <Text className="text-[17px]">{t('community.sessionExpired.title')}</Text>
      <Text className="mt-0.5 text-[15px] text-muted-foreground">
        {t('community.sessionExpired.message')}
      </Text>
      <Button className="mt-3 self-start" onPress={reconnectCommunitySession} isLoading={isLoading}>
        <Text>{t('community.sessionExpired.action')}</Text>
      </Button>
      <UnifiedAuthModal {...unifiedAuth} />
    </View>
  );
};

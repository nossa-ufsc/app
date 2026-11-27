import { useState } from 'react';
import { OnboardingLoginScreen } from './onboarding-login';
import { OnboardingInitialScreen } from './onboarding-initial';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { View } from 'react-native';

// Sem passo de campus: o servidor tira o campus de vínculo do CAGR no login.
export const OnboardingScreen = () => {
  const [scene, setScene] = useState<'initial' | 'login'>('initial');
  const insets = useSafeAreaInsets();

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
      {scene === 'initial' && (
        <OnboardingInitialScreen
          onNext={() => setScene('login')}
          onSkipToLogin={() => setScene('login')}
        />
      )}
      {scene === 'login' && <OnboardingLoginScreen onBack={() => setScene('initial')} />}
    </View>
  );
};

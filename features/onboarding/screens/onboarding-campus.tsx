import { Pressable, ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';

import { Text } from '@/ui/text';
import { useBrand } from '@/theme/brand';
import { useColorScheme } from '@/utils/use-color-scheme';
import { CAMPUS_LABELS } from '@/features/settings/utils/const';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { Campus } from '@/types';
import { cn } from '@/utils/cn';
import {
  ONBOARDING_MAX_WIDTH,
  OnboardingFooter,
  PrimaryAction,
} from '../components/primary-action';

export const OnboardingCampusScreen = ({
  onNext,
  onBack,
}: {
  onNext: () => void;
  onBack: () => void;
}) => {
  const { colors } = useColorScheme();
  const brand = useBrand();
  const { t } = useTranslation();
  const campuses = Object.entries(CAMPUS_LABELS) as [Campus, string][];
  const setCampus = useEnvironmentStore((state) => state.setCampus);
  const selectedCampus = useEnvironmentStore((state) => state.campus);

  return (
    <View className="flex-1 bg-background">
      <View className="h-12 flex-row items-center px-3">
        <Pressable
          onPress={onBack}
          hitSlop={10}
          accessibilityLabel={t('common.back')}
          className="h-10 w-10 items-center justify-center">
          <Ionicons name="chevron-back" size={24} color={colors.foreground} />
        </Pressable>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerClassName="w-full self-center px-6 pb-6 pt-4"
        contentContainerStyle={{ maxWidth: ONBOARDING_MAX_WIDTH + 48 }}>
        <Text className="text-[28px] font-semibold leading-[34px]">
          {t('onboarding.campus.title')}
        </Text>
        <Text className="mt-2 text-[17px] leading-6 text-muted-foreground">
          {t('onboarding.campus.subtitle')}
        </Text>

        <View className="mt-8 overflow-hidden rounded-2xl border border-border bg-card">
          {campuses.map(([key, label], idx) => {
            const isSelected = selectedCampus === key;
            return (
              <Pressable
                key={key}
                accessibilityRole="radio"
                accessibilityState={{ selected: isSelected }}
                onPress={() => {
                  Haptics.selectionAsync();
                  setCampus(key);
                }}
                className={cn(
                  'active:bg-foreground/5 h-14 flex-row items-center justify-between px-4',
                  idx < campuses.length - 1 && 'border-b border-border'
                )}>
                <Text className="text-[17px]">{label}</Text>
                {isSelected && <Ionicons name="checkmark" size={20} color={brand.ink} />}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      <OnboardingFooter>
        <PrimaryAction
          label={t('onboarding.campus.next')}
          onPress={onNext}
          disabled={!selectedCampus}
        />
      </OnboardingFooter>
    </View>
  );
};

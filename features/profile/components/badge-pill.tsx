import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';

type BadgeMeta = {
  icon: keyof typeof Ionicons.glyphMap;
  labelKey: string;
};

const BADGE_META: Record<string, BadgeMeta> = {
  verified_ufsc: {
    icon: 'shield-checkmark',
    labelKey: 'profile.badges.verified_ufsc',
  },
  contributor: {
    icon: 'git-branch',
    labelKey: 'profile.badges.contributor',
  },
  pioneer: {
    icon: 'sparkles',
    labelKey: 'profile.badges.pioneer',
  },
  veteran: {
    icon: 'school',
    labelKey: 'profile.badges.veteran',
  },
  reviewer: {
    icon: 'checkmark-circle',
    labelKey: 'profile.badges.reviewer',
  },
};

export const BadgePill = ({ badge }: { badge: string }) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const meta = BADGE_META[badge];
  if (!meta) return null;

  return (
    <View className="bg-foreground/5 flex-row items-center gap-1 rounded-full px-2.5 py-1">
      <Ionicons name={meta.icon} size={12} color={colors.grey} />
      <Text className="text-[13px] text-muted-foreground">{t(meta.labelKey)}</Text>
    </View>
  );
};

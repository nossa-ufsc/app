import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Pressable } from 'react-native';

import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';

/** "Horários da tabela oficial de dd/mm". */
export const SourceNote = ({ date }: { date: string | null }) => {
  const { t, i18n } = useTranslation();
  if (!date) return null;
  const d = new Date(date).toLocaleDateString(i18n.language, { day: '2-digit', month: '2-digit' });
  return (
    <Text variant="caption1" className="mt-2.5 text-muted-foreground">
      {t('map.bus.source', { date: d })}
    </Text>
  );
};

export const InfoNote = ({ text, onPress }: { text: string; onPress?: () => void }) => {
  const { colors } = useColorScheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      className="mt-3 flex-row items-center gap-2 rounded-xl px-3 py-2.5"
      style={{ backgroundColor: colors.grey6 }}>
      <Ionicons name="information-circle-outline" size={16} color={colors.grey2} />
      <Text className="flex-1 text-[13px] text-muted-foreground">{text}</Text>
    </Pressable>
  );
};

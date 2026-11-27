import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/ui/text';

/**
 * Selo discreto para sinalizar dados sincronizados oficialmente do Moodle da UFSC
 * (faltas, notas e atividades da turma).
 */
export const MoodleBadge = ({ label = 'Moodle' }: { label?: string }) => (
  <View className="flex-row items-center gap-1 rounded-full bg-[#F98012]/15 px-2 py-0.5">
    <Ionicons name="school-outline" size={11} color="#F98012" />
    <Text className="text-[11px] font-semibold text-[#F98012]">{label}</Text>
  </View>
);

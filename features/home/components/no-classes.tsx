import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';

export const NoClasses = ({ isToday }: { isToday: boolean }) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();

  return (
    <View className="flex-1 items-center justify-center pb-24">
      <View
        className="h-14 w-14 items-center justify-center rounded-full bg-card"
        style={{ borderCurve: 'continuous' }}>
        <Ionicons name="cafe-outline" size={26} color={colors.grey} />
      </View>
      <Text className="mt-4 text-[20px] font-semibold">
        {isToday ? t('home.noClassesTitle') : t('home.noClassesOnDay')}
      </Text>
    </View>
  );
};

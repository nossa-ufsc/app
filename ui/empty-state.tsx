import { View } from 'react-native';
import { Text } from '@/ui/text';

// Title/subtitle placeholder for screens with nothing to show. Centered in flex
// parents; inside a ScrollView (no height to center in) the vertical padding places it.
// Pass an optional action (e.g. a Button) rendered below the subtitle.
export const EmptyState = ({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children?: React.ReactNode;
}) => {
  return (
    <View className="flex-1 items-center justify-center px-8 py-24">
      <Text className="text-center text-lg font-medium">{title}</Text>
      {subtitle ? <Text className="mt-2 text-center text-muted-foreground">{subtitle}</Text> : null}
      {children}
    </View>
  );
};

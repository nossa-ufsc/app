import { ScrollView, View } from 'react-native';
import { SkeletonBlock as Bar, SkeletonPulse } from '@/ui/skeleton';

/** Mesmo desenho da lista: chips de categoria e cartões com capa 16:9. */
export const EventsLoadingState = () => (
  <ScrollView
    scrollEnabled={false}
    contentInsetAdjustmentBehavior="automatic"
    contentContainerClassName="p-4">
    <SkeletonPulse className="gap-3">
      <View className="flex-row gap-2 pt-1">
        {[56, 64, 82, 66, 60].map((w, idx) => (
          <Bar key={idx} width={w} height={32} radius={16} />
        ))}
      </View>
      {[0, 1].map((idx) => (
        <View
          key={idx}
          className="overflow-hidden rounded-2xl bg-card"
          style={{ borderCurve: 'continuous' }}>
          <View className="bg-foreground/10 w-full" style={{ aspectRatio: 16 / 9 }} />
          <View className="gap-2 px-4 pb-4 pt-3.5">
            <Bar width={140} height={12} />
            <Bar width="80%" height={17} />
            <Bar width="58%" height={14} />
          </View>
        </View>
      ))}
    </SkeletonPulse>
  </ScrollView>
);

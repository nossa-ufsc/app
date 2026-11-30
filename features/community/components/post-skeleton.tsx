import { ScrollView, View } from 'react-native';

import { SkeletonBlock as Bar, SkeletonPulse } from '@/ui/skeleton';

/**
 * Esqueleto do post enquanto carrega: mesmas posições do conteúdo real (meta,
 * título, autor, corpo, ações).
 */
export const PostSkeleton = () => (
  <ScrollView
    className="flex-1 bg-background"
    contentInsetAdjustmentBehavior="automatic"
    contentContainerClassName="px-4 pt-2"
    scrollEnabled={false}>
    <SkeletonPulse>
      <Bar width={140} height={11} />
      <Bar width="92%" height={22} className="mt-3.5" />
      <Bar width="64%" height={22} className="mt-2" />

      <View className="mt-4 flex-row items-center gap-2">
        <Bar width={28} height={28} radius={14} />
        <Bar width={170} height={13} />
      </View>

      <Bar width="100%" height={15} className="mt-5" />
      <Bar width="96%" height={15} className="mt-2.5" />
      <Bar width="58%" height={15} className="mt-2.5" />

      <View className="mt-5 flex-row items-center gap-5 border-b border-border pb-3">
        <Bar width={28} height={13} />
        <Bar width={56} height={13} />
      </View>

      <Bar width={110} height={17} className="mt-7" />
    </SkeletonPulse>
  </ScrollView>
);

/** Cards de post enquanto o feed carrega: mesmo formato e espaçamento dos reais. */
export const PostFeedSkeleton = ({ count = 3 }: { count?: number }) => (
  <SkeletonPulse className="gap-3">
    {Array.from({ length: count }, (_, index) => (
      <View
        key={index}
        className="rounded-2xl bg-card px-4 pt-3.5 pb-3"
        style={{ borderCurve: 'continuous' }}>
        <View className="flex-row items-center gap-1.5">
          <Bar width={64} height={17} radius={9} />
          <Bar width={36} height={11} />
        </View>
        <Bar width={index % 2 ? '70%' : '88%'} height={17} className="mt-3" />
        <Bar width="96%" height={13} className="mt-2.5" />
        <Bar width="54%" height={13} className="mt-2" />
        <View className="mt-4 flex-row items-center gap-5">
          <Bar width={28} height={12} />
          <Bar width={28} height={12} />
          <View className="flex-1" />
          <Bar width={90} height={12} />
        </View>
      </View>
    ))}
  </SkeletonPulse>
);

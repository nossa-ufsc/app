import { memo } from 'react';
import { Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from 'convex/react';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { api } from '@/convex/_generated/api';
import type { FeedPost } from '@/features/community/components/post-card';
import { timeAgo } from '@/features/community/utils/community';
import { UserAvatar } from '@/features/profile/components/user-avatar';
import type { HomeLayouts } from '@/types';
import { SectionHeader } from '@/ui/section-header';
import { SkeletonBlock as Bar, SkeletonPulse } from '@/ui/skeleton';
import { openTab } from '@/features/tab-bar/utils/open-tab';
import { Text } from '@/ui/text';
import { cn } from '@/utils/cn';
import { isConvexConfigured } from '@/utils/convex';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { noOrphan, tabular } from '../../hooks/use-home-today';
import { haptic } from '../home-ui';
import { reveal } from './motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export const CommunitySection = memo(({ layout }: { layout: HomeLayouts['community'] }) => {
  const { t } = useTranslation();
  const campus = useEnvironmentStore((s) => s.campus);
  const posts = useQuery(
    api.posts.listTopWeek,
    isConvexConfigured ? { limit: 3, compact: true, campus: campus ?? undefined } : 'skip'
  ) as FeedPost[] | undefined;
  const isLoading = isConvexConfigured && posts === undefined;
  const top = (posts ?? []).slice(0, 3);
  if (!isLoading && top.length === 0) return null;

  return (
    <View className="mb-10 px-5">
      <SectionHeader
        title={t('homeHub.community')}
        detail={t('homeHub.trendingShort')}
        action={t('homeHub.seeAll')}
        onAction={() => openTab('community')}
      />
      <PostList posts={top} isLoading={isLoading} titlesOnly={layout === 'titles'} />
    </View>
  );
});

/** O que a home mostra de um post. */
export type HomePost = Pick<
  FeedPost,
  'title' | 'flair' | 'subjectCode' | 'createdAt' | 'upvotesCount' | 'commentsCount'
> & {
  _id: string;
  author: Pick<NonNullable<FeedPost['author']>, 'displayName' | 'avatarUrl'> | null;
};

export const PostList = ({
  posts,
  isLoading,
  titlesOnly,
}: {
  posts: HomePost[];
  isLoading: boolean;
  titlesOnly: boolean;
}) => (
  <View className="overflow-hidden rounded-2xl bg-card" style={{ borderCurve: 'continuous' }}>
    {isLoading ? <CommunitySkeleton titlesOnly={titlesOnly} /> : null}
    {posts.map((post, index) => (
      <AnimatedPressable
        key={post._id}
        entering={reveal}
        onPress={() => {
          haptic();
          router.push({ pathname: '/post/[id]', params: { id: post._id } });
        }}
        className={cn('px-4 py-3 active:bg-foreground/5', index > 0 && 'border-t border-border')}>
        {titlesOnly ? <PostTitle post={post} /> : <PostDetails post={post} />}
      </AnimatedPressable>
    ))}
  </View>
);

const Count = ({ icon, value }: { icon: 'arrow-up' | 'chatbubble-outline'; value: number }) => {
  const { colors } = useColorScheme();
  return (
    <View className="flex-row items-center gap-1">
      <Ionicons name={icon} size={icon === 'arrow-up' ? 14 : 13} color={colors.grey} />
      <Text className="text-[13px] leading-4 text-muted-foreground" style={tabular}>
        {value}
      </Text>
    </View>
  );
};

const PostTitle = ({ post }: { post: HomePost }) => (
  <View className="flex-row items-center gap-4">
    <Text className="flex-1 text-[16px] leading-[21px] font-medium" numberOfLines={2}>
      {noOrphan(post.title)}
    </Text>
    <Count icon="chatbubble-outline" value={post.commentsCount} />
  </View>
);

const PostDetails = ({ post }: { post: HomePost }) => {
  const { t } = useTranslation();
  return (
    <>
      <Text className="text-[13px] leading-4 text-muted-foreground">
        {[post.subjectCode, t(`community.flairs.${post.flair}`), timeAgo(t, post.createdAt)]
          .filter(Boolean)
          .join(' · ')}
      </Text>
      <Text className="mt-1 text-[16px] leading-[21px] font-semibold" numberOfLines={2}>
        {noOrphan(post.title)}
      </Text>
      <View className="mt-2 flex-row items-center gap-4">
        <Count icon="arrow-up" value={post.upvotesCount} />
        <Count icon="chatbubble-outline" value={post.commentsCount} />
        {post.author ? (
          <View className="flex-1 flex-row items-center justify-end gap-1.5">
            <UserAvatar
              name={post.author.displayName}
              avatarUrl={post.author.avatarUrl}
              size={20}
            />
            <Text className="shrink text-[13px] text-muted-foreground" numberOfLines={1}>
              {post.author.displayName}
            </Text>
          </View>
        ) : null}
      </View>
    </>
  );
};

/** Três linhas no cartão, no desenho de cada layout. */
const CommunitySkeleton = ({ titlesOnly }: { titlesOnly: boolean }) => (
  <SkeletonPulse>
    {[0.82, 0.64, 0.74].map((title, index) => (
      <View key={index} className={cn('px-4 py-3', index > 0 && 'border-t border-border')}>
        {titlesOnly ? (
          <Bar width={`${title * 100}%`} height={15} className="my-[3px]" />
        ) : (
          <>
            <Bar width={130} height={11} className="mt-0.5" />
            <Bar width={`${title * 100}%`} height={15} className="mt-2" />
            <View className="mt-2.5 flex-row gap-4">
              <Bar width={26} height={11} />
              <Bar width={26} height={11} />
            </View>
          </>
        )}
      </View>
    ))}
  </SkeletonPulse>
);

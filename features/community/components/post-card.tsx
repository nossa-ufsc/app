import { memo, useCallback } from 'react';
import { Pressable, View } from 'react-native';
import { Image } from '@/ui/image';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useMutation } from 'convex/react';
import { useTranslation } from 'react-i18next';

import { api } from '@/convex/_generated/api';
import type { FunctionReturnType } from 'convex/server';
import { Text } from '@/ui/text';
import { useBrand } from '@/theme/brand';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useIsPendingRemoval, useToast } from '@/ui/toast';
import { groupedEdgeClass } from '@/ui/grouped-list';
import { useOptimisticCountToggle } from '@/utils/pagination';
import { cn } from '@/utils/cn';
import { UserAvatar } from '@/features/profile/components/user-avatar';
import { communityErrorMessage, timeAgo } from '../utils/community';

export type FeedPost = NonNullable<FunctionReturnType<typeof api.posts.get>>;

const tabular = { fontVariant: ['tabular-nums'] as const };

/** Seta e contagem; azul quando a pessoa apoiou (com atualização otimista instantânea). */
export const VoteButton = memo(function VoteButton({
  voted,
  count,
  onPress,
  disabled = false,
}: {
  voted: boolean;
  count: number;
  onPress: () => Promise<unknown> | void;
  /** Fórum de outro campus: mostra a contagem, mas não deixa votar. */
  disabled?: boolean;
}) {
  const brand = useBrand();
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const toast = useToast();
  const onError = useCallback(
    (error: unknown) => toast.show({ message: communityErrorMessage(t, error) }),
    [toast, t]
  );
  const {
    active,
    count: displayCount,
    toggle,
  } = useOptimisticCountToggle(voted, count, onPress, onError);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active, disabled }}
      accessibilityLabel={t('community.upvote')}
      disabled={disabled}
      hitSlop={10}
      onPress={() => {
        Haptics.selectionAsync();
        toggle();
      }}
      className={cn('h-8 flex-row items-center gap-1', !disabled && 'active:opacity-50')}>
      <Ionicons name="arrow-up" size={16} color={active ? brand.ink : colors.grey} />
      <Text
        className={cn('text-[13px]', active ? 'font-semibold' : 'text-muted-foreground')}
        style={[tabular, active ? { color: brand.ink } : null]}>
        {displayCount}
      </Text>
    </Pressable>
  );
});

/**
 * Linha de post para listas agrupadas: categoria e tempo, título, até duas
 * linhas do texto e, se houver, a primeira imagem em miniatura à direita (com
 * quantas mais existem). Embaixo, apoio, comentários, anexos e autor. Sem fundo próprio: quem lista dá o cartão.
 */
export const PostCard = memo(function PostCard({
  post,
  showSubject,
}: {
  post: FeedPost;
  showSubject?: boolean;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const toggleVote = useMutation(api.posts.toggleVote);
  const pendingRemoval = useIsPendingRemoval(post._id);

  const open = useCallback(() => {
    Haptics.selectionAsync();
    router.push({ pathname: '/post/[id]', params: { id: post._id } });
  }, [post._id]);

  const handleVote = useCallback(() => toggleVote({ postId: post._id }), [toggleVote, post._id]);

  const meta = [
    showSubject ? post.subjectCode : null,
    t(`community.flairs.${post.flair}`),
    timeAgo(t, post.createdAt),
  ]
    .filter(Boolean)
    .join(' · ');

  const imagesCount = post.imagesCount ?? post.images.length;
  const filesCount = post.filesCount ?? post.files.length;

  if (pendingRemoval) return null;

  return (
    <Pressable onPress={open} className="px-4 pt-3 pb-1 active:bg-foreground/5">
      <View className="flex-row gap-3">
        <View className="flex-1">
          <Text className="text-[13px] leading-4 text-muted-foreground" numberOfLines={1}>
            {meta}
          </Text>
          <Text className="mt-1 text-[17px] leading-[22px] font-semibold" numberOfLines={3}>
            {post.title}
          </Text>
          {post.body ? (
            <Text className="mt-1 text-[15px] leading-5 text-muted-foreground" numberOfLines={2}>
              {post.body}
            </Text>
          ) : null}
          {post.linkPreview ? (
            <View className="mt-1 flex-row items-center gap-1">
              <Ionicons name="link-outline" size={13} color={colors.grey} />
              <Text className="shrink text-[13px] text-muted-foreground" numberOfLines={1}>
                {post.linkPreview.domain}
              </Text>
            </View>
          ) : null}
        </View>
        {post.thumbnail ? (
          <View className="mt-1 self-start">
            <Image
              source={{ uri: post.thumbnail }}
              className="h-16 w-16 rounded-lg bg-foreground/5"
              contentFit="cover"
              recyclingKey={post.thumbnail}
            />
            {imagesCount > 1 ? (
              <View className="absolute right-1 bottom-1 rounded-md bg-black/60 px-1.5 py-0.5">
                <Text className="text-[11px] font-semibold text-white" style={tabular}>
                  +{imagesCount - 1}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>

      <View className="mt-1 flex-row items-center gap-4">
        <VoteButton
          voted={post.hasVoted}
          count={post.upvotesCount}
          onPress={handleVote}
          disabled={post.canParticipate === false}
        />
        <View className="h-8 flex-row items-center gap-1">
          <Ionicons name="chatbubble-outline" size={14} color={colors.grey} />
          <Text className="text-[13px] text-muted-foreground" style={tabular}>
            {post.commentsCount}
          </Text>
        </View>
        {filesCount > 0 ? (
          <View
            className="h-8 flex-row items-center gap-1"
            accessibilityLabel={t('community.post.filesCount', { count: filesCount })}>
            <Ionicons name="attach" size={15} color={colors.grey} />
            <Text className="text-[13px] text-muted-foreground" style={tabular}>
              {filesCount}
            </Text>
          </View>
        ) : null}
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
        ) : (
          <View className="flex-1" />
        )}
      </View>
    </Pressable>
  );
});

/** Wrapper memoizado para FlatList agrupada: só o último item muda de borda ao carregar mais. */
export const GroupedPostRow = memo(function GroupedPostRow({
  post,
  isFirst,
  isLast,
  showSubject,
}: {
  post: FeedPost;
  isFirst: boolean;
  isLast: boolean;
  showSubject?: boolean;
}) {
  return (
    <View className={groupedEdgeClass(isFirst, isLast)}>
      <PostCard post={post} showSubject={showSubject} />
    </View>
  );
});

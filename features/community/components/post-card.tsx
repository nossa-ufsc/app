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
import { useEnvironmentStore } from '@/utils/use-environment-store';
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
 * Card de post nos feeds: matéria (se pedida) com a categoria embaixo; título, até duas
 * linhas do texto e, se houver, a primeira imagem em miniatura à direita (com quantas
 * mais existem). Embaixo, apoio, comentários, anexos e autor.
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
  const subjectName = useEnvironmentStore((state) =>
    showSubject && post.subjectCode
      ? (state.subjects?.find((s) => s.code === post.subjectCode)?.name ?? post.subjectCode)
      : null
  );

  const open = useCallback(() => {
    Haptics.selectionAsync();
    router.push({ pathname: '/post/[id]', params: { id: post._id } });
  }, [post._id]);

  const handleVote = useCallback(() => toggleVote({ postId: post._id }), [toggleVote, post._id]);

  const imagesCount = post.imagesCount ?? post.images.length;
  const filesCount = post.filesCount ?? post.files.length;
  const flairLabel = t(`community.flairs.${post.flair}`);
  const createdLabel = timeAgo(t, post.createdAt);

  if (pendingRemoval) return null;

  return (
    <Pressable
      onPress={open}
      className="rounded-2xl bg-card px-4 pt-3.5 pb-1.5 active:opacity-80"
      style={{ borderCurve: 'continuous' }}>
      <View className="flex-row gap-3">
        <View className="flex-1">
          {subjectName ? (
            <Text
              className="text-[13px] leading-4 font-medium text-muted-foreground"
              numberOfLines={1}>
              {subjectName}
            </Text>
          ) : null}
          <Text
            className={cn('text-[13px] leading-4 text-muted-foreground', subjectName && 'mt-0.5')}
            numberOfLines={1}>
            {flairLabel}
          </Text>
          <Text className="mt-1.5 text-[17px] leading-[22px] font-semibold" numberOfLines={3}>
            {post.title}
          </Text>
          {post.body ? (
            <Text className="mt-1 text-[15px] leading-5 text-muted-foreground" numberOfLines={2}>
              {post.body}
            </Text>
          ) : null}
          {post.linkPreview ? (
            <View className="mt-2 max-w-full flex-row items-center gap-1 self-start rounded-full bg-foreground/5 px-2 py-[3px]">
              <Ionicons name="link-outline" size={12} color={colors.grey} />
              <Text className="shrink text-[12px] text-muted-foreground" numberOfLines={1}>
                {post.linkPreview.domain}
              </Text>
            </View>
          ) : null}
        </View>
        {post.thumbnail ? (
          <View className="self-start">
            <Image
              source={{ uri: post.thumbnail }}
              className="h-[76px] w-[76px] rounded-xl bg-foreground/5"
              style={{ borderCurve: 'continuous' }}
              contentFit="cover"
              recyclingKey={post.thumbnail}
            />
            {imagesCount > 1 ? (
              <View className="absolute right-1 bottom-1 flex-row items-center gap-0.5 rounded-md bg-black/60 px-1.5 py-0.5">
                <Ionicons name="images" size={10} color="#fff" />
                <Text className="text-[11px] font-semibold text-white" style={tabular}>
                  {imagesCount - 1}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>

      <View className="mt-1.5 flex-row items-center gap-4">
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
            <Ionicons name="document-attach-outline" size={14} color={colors.grey} />
            <Text className="text-[13px] text-muted-foreground" style={tabular}>
              {filesCount}
            </Text>
          </View>
        ) : null}
        <View className="flex-1 flex-row items-center justify-end gap-1.5">
          {post.author ? (
            <>
              <UserAvatar
                name={post.author.displayName}
                avatarUrl={post.author.avatarUrl}
                size={20}
              />
              <Text className="shrink text-[13px] text-muted-foreground" numberOfLines={1}>
                {post.author.displayName}
              </Text>
              <Text className="text-[13px] text-muted-foreground">·</Text>
            </>
          ) : null}
          <Text className="text-[13px] text-muted-foreground" numberOfLines={1}>
            {createdLabel}
          </Text>
        </View>
      </View>
    </Pressable>
  );
});

/** Respiro entre os cards de post nos feeds. */
export const PostSeparator = () => <View className="h-3" />;

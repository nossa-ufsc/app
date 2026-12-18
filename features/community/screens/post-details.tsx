import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  ScrollView,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Image } from '@/ui/image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as DropdownMenu from 'zeego/dropdown-menu';
import { useAction, useMutation, usePaginatedQuery, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { usePostHog } from 'posthog-react-native';
import type { TFunction } from 'i18next';

import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { Text } from '@/ui/text';
import { useActionSheet } from '@/ui/action-sheet';
import { useToast } from '@/ui/toast';
import { SubjectCode } from '@/ui/subject-code';
import { ImageViewer } from '@/ui/image-viewer';
import { SectionHeader } from '@/ui/section-header';
import { useBrand } from '@/theme/brand';
import { useColorScheme } from '@/utils/use-color-scheme';
import { UserAvatar } from '@/features/profile/components/user-avatar';
import { cn } from '@/utils/cn';
import { LIST_PERF_PROPS, useAutoFillPagination } from '@/utils/pagination';
import { VoteButton } from '../components/post-card';
import { PostSkeleton } from '../components/post-skeleton';
import { communityErrorMessage, formatBytes, moderationMessage, timeAgo } from '../utils/community';
import { CAMPUS_LABELS } from '@/features/settings/utils/const';
import type { Campus } from '@/types';
import { openAttachment } from '../utils/open-attachment';
import { LinkifiedText, LinkPreviewCard } from '../components/linkified-text';
import { PostBody } from '../components/post-markdown';
import { useGuidelinesGate } from '../hooks/use-guidelines-gate';
import { isReduceMotionEnabled } from '@/utils/reduce-motion';

/** Respiro embaixo do campo de comentário com o teclado aberto. */
const COMPOSER_BOTTOM_GAP = 8;

type RootComment = FunctionReturnType<typeof api.comments.listRootPaginated>['page'][number];

/** Post do fórum de outro campus: dá para ler, mas não comentar nem votar. */
const ReadOnlyPostContext = createContext(false);
type Comment = Omit<RootComment, 'replies' | 'hasMoreReplies'>;
type Post = NonNullable<FunctionReturnType<typeof api.posts.get>>;

const COMMENTS_PAGE_SIZE = 15;
const REPLIES_PAGE_SIZE = 15;

/**
 * Uma imagem ocupa a largura; várias viram um carrossel que deixa a próxima à mostra.
 * Tocar abre a imagem em tela cheia.
 */
const PostImages = memo(function PostImages({
  images,
  onOpen,
}: {
  images: string[];
  onOpen: (uri: string) => void;
}) {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  if (images.length === 0) return null;

  const single = images.length === 1;
  const itemWidth = single ? width - 32 : Math.round((width - 32) * 0.85);
  const items = images.map((uri) => (
    <Pressable
      key={uri}
      accessibilityRole="imagebutton"
      accessibilityLabel={t('imageViewer.open')}
      onPress={() => {
        Haptics.selectionAsync();
        onOpen(uri);
      }}
      className="active:opacity-80">
      <Image
        source={{ uri }}
        style={{ width: itemWidth }}
        className="h-64 rounded-xl bg-foreground/5"
        contentFit="cover"
      />
    </Pressable>
  ));

  if (single) return <View className="mt-4">{items}</View>;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      snapToInterval={itemWidth + 8}
      decelerationRate="fast"
      className="-mx-4 mt-4"
      contentContainerClassName="gap-2 px-4">
      {items}
    </ScrollView>
  );
});

const FILE_LABELS: Record<string, string> = {
  pdf: 'PDF',
  docx: 'Word',
  pptx: 'PowerPoint',
  xlsx: 'Excel',
  odt: 'OpenDocument',
  odp: 'OpenDocument',
  ods: 'OpenDocument',
};

const PostFiles = memo(function PostFiles({ files }: { files: Post['files'] }) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  const [opening, setOpening] = useState<string | null>(null);
  if (files.length === 0) return null;

  const open = async (file: Post['files'][number]) => {
    Haptics.selectionAsync();
    setOpening(file.url);
    try {
      await openAttachment(file);
    } catch {
      Alert.alert(t('community.post.fileOpenError'));
    } finally {
      setOpening(null);
    }
  };

  return (
    <View className="mt-4 overflow-hidden rounded-xl bg-card">
      {files.map((file, index) => {
        const ext = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase();
        return (
          <Pressable
            key={file.url}
            accessibilityRole="button"
            accessibilityHint={t('community.post.openFile')}
            onPress={() => open(file)}
            disabled={opening !== null}
            className={cn(
              'min-h-14 flex-row items-center gap-3 px-4 py-2 active:bg-foreground/5',
              index > 0 && 'border-t border-border'
            )}>
            <Ionicons name="document-text-outline" size={22} color={brand.ink} />
            <View className="flex-1">
              <Text className="text-[15px]" numberOfLines={2} ellipsizeMode="middle">
                {file.name}
              </Text>
              <Text className="text-[13px] text-muted-foreground">
                {[FILE_LABELS[ext], formatBytes(file.size)].filter(Boolean).join(' · ')}
              </Text>
            </View>
            {opening === file.url ? (
              <ActivityIndicator color={colors.grey} />
            ) : (
              <Ionicons name="chevron-forward" size={16} color={colors.grey} />
            )}
          </Pressable>
        );
      })}
    </View>
  );
});

type ReportReason = 'harassment' | 'sexual' | 'political' | 'spam' | 'other';
const REPORT_REASONS: ReportReason[] = ['harassment', 'sexual', 'political', 'spam', 'other'];

/**
 * Itens de denúncia e bloqueio para menus zeego. É função (não componente) para
 * o menu nativo receber os itens direto.
 */
const moderationMenuItems = (
  t: TFunction,
  onReport: (reason: ReportReason) => void,
  onBlock?: () => void
) => [
  <DropdownMenu.Sub key="report">
    <DropdownMenu.SubTrigger key="report-trigger">
      <DropdownMenu.ItemTitle>{t('community.report.action')}</DropdownMenu.ItemTitle>
    </DropdownMenu.SubTrigger>
    <DropdownMenu.SubContent>
      {REPORT_REASONS.map((reason) => (
        <DropdownMenu.Item key={reason} onSelect={() => onReport(reason)}>
          <DropdownMenu.ItemTitle>{t(`community.report.reasons.${reason}`)}</DropdownMenu.ItemTitle>
        </DropdownMenu.Item>
      ))}
    </DropdownMenu.SubContent>
  </DropdownMenu.Sub>,
  ...(onBlock
    ? [
        <DropdownMenu.Item key="block" destructive onSelect={onBlock}>
          <DropdownMenu.ItemTitle>{t('community.block.action')}</DropdownMenu.ItemTitle>
        </DropdownMenu.Item>,
      ]
    : []),
];

const CommentRow = memo(function CommentRow({
  comment,
  isReply,
  onReply,
  onReport,
  onBlock,
  onDelete,
  highlighted,
}: {
  comment: Comment;
  isReply: boolean;
  highlighted?: boolean;
  onReply: (comment: Comment) => void;
  onReport: (commentId: Id<'comments'>, reason: ReportReason) => void;
  onBlock?: (userId: Id<'users'>) => void;
  onDelete: (commentId: Id<'comments'>) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const readOnly = useContext(ReadOnlyPostContext);
  const toggleVote = useMutation(api.comments.toggleVote);

  const handleVote = useCallback(
    () => toggleVote({ commentId: comment._id }),
    [toggleVote, comment._id]
  );

  return (
    <View
      className={cn(
        'flex-row gap-3 py-3',
        isReply && 'pl-11',
        highlighted && '-mx-2 rounded-xl bg-primary/10 px-2'
      )}>
      {comment.author ? (
        <Pressable
          onPress={() =>
            router.push({ pathname: '/profile/[id]', params: { id: comment.author!._id } })
          }>
          <UserAvatar
            name={comment.author.displayName}
            avatarUrl={comment.author.avatarUrl}
            size={32}
          />
        </Pressable>
      ) : (
        <View className="h-8 w-8 rounded-full bg-foreground/10" />
      )}
      <View className="flex-1">
        {/* Nome e curso encolhem (cortando no fim); a hora fica sempre visível. */}
        <View className="flex-row items-baseline">
          <Text className="shrink text-[13px] text-muted-foreground" numberOfLines={1}>
            {comment.author ? (
              <Text className="text-[13px] font-medium text-foreground">
                {comment.author.displayName}
              </Text>
            ) : null}
            {comment.author?.course ? ` · ${comment.author.course}` : ''}
          </Text>
          <Text className="text-[13px] text-muted-foreground">
            {` · ${timeAgo(t, comment.createdAt)}`}
          </Text>
        </View>
        {comment.body ? (
          <LinkifiedText className="mt-0.5 text-[15px] leading-5">{comment.body}</LinkifiedText>
        ) : (
          <Text className="mt-0.5 text-[15px] leading-5 text-muted-foreground">
            {t('community.comment.removed')}
          </Text>
        )}
        {comment.body ? (
          <View className="mt-1 flex-row items-center gap-4">
            <VoteButton
              voted={comment.hasVoted}
              count={comment.upvotesCount}
              onPress={handleVote}
              disabled={readOnly}
            />
            {readOnly ? null : (
              <Pressable
                hitSlop={8}
                onPress={() => onReply(comment)}
                className="h-8 justify-center active:opacity-50">
                <Text className="text-[13px] text-muted-foreground">
                  {t('community.comment.reply')}
                </Text>
              </Pressable>
            )}
            <DropdownMenu.Root>
              <DropdownMenu.Trigger>
                <Pressable hitSlop={8} className="h-8 justify-center active:opacity-50">
                  <Ionicons name="ellipsis-horizontal" size={16} color={colors.grey} />
                </Pressable>
              </DropdownMenu.Trigger>
              <DropdownMenu.Content>
                {comment.isMine ? (
                  <DropdownMenu.Item
                    key="delete"
                    destructive
                    onSelect={() => onDelete(comment._id)}>
                    <DropdownMenu.ItemTitle>{t('community.comment.delete')}</DropdownMenu.ItemTitle>
                  </DropdownMenu.Item>
                ) : (
                  moderationMenuItems(
                    t,
                    (reason) => onReport(comment._id, reason),
                    comment.author && onBlock ? () => onBlock(comment.author!._id) : undefined
                  )
                )}
              </DropdownMenu.Content>
            </DropdownMenu.Root>
          </View>
        ) : null}
      </View>
    </View>
  );
});

/** Carrega respostas adicionais de um comentário raiz sob demanda, paginadas. */
const ExpandedReplies = memo(function ExpandedReplies({
  postId,
  parentCommentId,
  previewIds,
  highlightedId,
  onReply,
  onReport,
  onBlock,
  onDelete,
}: {
  postId: Id<'posts'>;
  parentCommentId: Id<'comments'>;
  previewIds: Set<string>;
  highlightedId: string | null;
  onReply: (comment: Comment) => void;
  onReport: (commentId: Id<'comments'>, reason: ReportReason) => void;
  onBlock: (userId: Id<'users'>) => void;
  onDelete: (commentId: Id<'comments'>) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  const replies = usePaginatedQuery(
    api.comments.listReplies,
    { postId, parentCommentId },
    { initialNumItems: REPLIES_PAGE_SIZE }
  );

  // Evita duplicar as 3 primeiras que já vieram inline no comentário raiz.
  const extra = useMemo(
    () => replies.results.filter((reply) => !previewIds.has(reply._id)),
    [replies.results, previewIds]
  );

  return (
    <View>
      {extra.map((reply) => (
        <CommentRow
          key={reply._id}
          comment={reply}
          isReply
          highlighted={highlightedId === reply._id}
          onReply={onReply}
          onReport={onReport}
          onBlock={onBlock}
          onDelete={onDelete}
        />
      ))}
      {replies.status === 'LoadingFirstPage' ? (
        <View className="min-h-9 items-start justify-center py-2 pl-11">
          <ActivityIndicator size="small" color={colors.grey} />
        </View>
      ) : replies.status === 'CanLoadMore' || replies.status === 'LoadingMore' ? (
        <Pressable
          hitSlop={8}
          disabled={replies.status === 'LoadingMore'}
          accessibilityRole="button"
          accessibilityState={{
            disabled: replies.status === 'LoadingMore',
            busy: replies.status === 'LoadingMore',
          }}
          onPress={() => replies.loadMore(REPLIES_PAGE_SIZE)}
          className="self-start py-2 pl-11 active:opacity-60">
          <View>
            <Text
              className={cn(
                'text-[13px] font-medium',
                replies.status === 'LoadingMore' && 'opacity-0'
              )}
              style={{ color: brand.ink }}
              accessibilityElementsHidden={replies.status === 'LoadingMore'}
              importantForAccessibility={
                replies.status === 'LoadingMore' ? 'no-hide-descendants' : 'auto'
              }>
              {t('community.comment.loadMoreReplies')}
            </Text>
            {replies.status === 'LoadingMore' ? (
              <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
                <ActivityIndicator
                  size="small"
                  color={colors.grey}
                  accessibilityLabel={t('common.loading')}
                />
              </View>
            ) : null}
          </View>
        </Pressable>
      ) : null}
    </View>
  );
});

const ThreadBlock = memo(function ThreadBlock({
  root,
  postId,
  highlightedId,
  expanded,
  onExpand,
  onReply,
  onReport,
  onBlock,
  onDelete,
}: {
  root: RootComment;
  postId: Id<'posts'>;
  highlightedId: string | null;
  expanded: boolean;
  onExpand: (rootId: Id<'comments'>) => void;
  onReply: (comment: Comment) => void;
  onReport: (commentId: Id<'comments'>, reason: ReportReason) => void;
  onBlock: (userId: Id<'users'>) => void;
  onDelete: (commentId: Id<'comments'>) => void;
}) {
  const { t } = useTranslation();
  const brand = useBrand();
  const previewIds = useMemo(() => new Set<string>(root.replies.map((r) => r._id)), [root.replies]);

  return (
    <View>
      <CommentRow
        comment={root}
        isReply={false}
        highlighted={highlightedId === root._id}
        onReply={onReply}
        onReport={onReport}
        onBlock={onBlock}
        onDelete={onDelete}
      />
      {root.replies.map((reply) => (
        <CommentRow
          key={reply._id}
          comment={reply}
          isReply
          highlighted={highlightedId === reply._id}
          onReply={onReply}
          onReport={onReport}
          onBlock={onBlock}
          onDelete={onDelete}
        />
      ))}
      {expanded ? (
        <ExpandedReplies
          postId={postId}
          parentCommentId={root._id}
          previewIds={previewIds}
          highlightedId={highlightedId}
          onReply={onReply}
          onReport={onReport}
          onBlock={onBlock}
          onDelete={onDelete}
        />
      ) : root.hasMoreReplies ? (
        <Pressable
          hitSlop={8}
          onPress={() => onExpand(root._id)}
          className="py-2 pl-11 active:opacity-60">
          <Text className="text-[13px] font-medium" style={{ color: brand.ink }}>
            {t('community.comment.loadMoreReplies')}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
});

/** Cabeçalho do post memoizado: digitar um comentário nunca re-renderiza imagens ou anexos. */
const PostDetailsHeader = memo(function PostDetailsHeader({
  post,
  onVote,
  onToggleSave,
}: {
  post: Post;
  onVote: () => Promise<unknown>;
  onToggleSave: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  const toast = useToast();
  const [openImage, setOpenImage] = useState<string | null>(null);
  // Última imagem aberta: o visor continua nela durante o fade de saída.
  const [viewerImage, setViewerImage] = useState<string | null>(null);
  const [optimisticSaved, setOptimisticSaved] = useState<boolean | null>(null);

  const handleOpenImage = useCallback((uri: string) => {
    setViewerImage(uri);
    setOpenImage(uri);
  }, []);

  useEffect(() => {
    setOptimisticSaved(null);
  }, [post.isSaved]);

  const saved = optimisticSaved ?? post.isSaved;

  const handleSave = useCallback(() => {
    Haptics.selectionAsync();
    const next = !saved;
    setOptimisticSaved(next);
    onToggleSave().catch((error) => {
      setOptimisticSaved(null);
      toast.show({ message: communityErrorMessage(t, error) });
    });
  }, [saved, onToggleSave, toast, t]);

  return (
    <View className="pb-2">
      <View className="flex-row items-center gap-2">
        {post.subjectCode ? (
          <Pressable
            accessibilityRole="link"
            hitSlop={10}
            onPress={() =>
              router.push({ pathname: '/room/[id]', params: { id: post.subjectCode! } })
            }
            className="active:opacity-50">
            <SubjectCode code={post.subjectCode} />
          </Pressable>
        ) : null}
        <Text className="text-[13px] text-muted-foreground">
          {t(`community.flairs.${post.flair}`)} · {timeAgo(t, post.createdAt)}
        </Text>
        {post.editedAt ? (
          // "editado" leva ao histórico: quem lê vê o que mudou.
          <Pressable
            accessibilityRole="button"
            accessibilityHint={t('community.history.open')}
            hitSlop={8}
            onPress={() => router.push({ pathname: '/post-history', params: { id: post._id } })}
            className="active:opacity-60">
            <Text className="text-[13px] text-muted-foreground underline">
              {t('community.post.edited')}
            </Text>
          </Pressable>
        ) : null}
      </View>
      <Text className="mt-2 text-[22px] leading-7 font-semibold">{post.title}</Text>

      {post.author ? (
        <Pressable
          onPress={() =>
            router.push({ pathname: '/profile/[id]', params: { id: post.author!._id } })
          }
          className="mt-3 flex-row items-center gap-2.5 self-start active:opacity-70">
          <UserAvatar name={post.author.displayName} avatarUrl={post.author.avatarUrl} size={32} />
          {/* Nome e curso numa linha cada: nomes de até 60 caracteres cortam, não empurram. */}
          <View className="shrink">
            <Text className="text-[15px] leading-5 font-medium" numberOfLines={1}>
              {post.author.displayName}
            </Text>
            {post.author.course ? (
              <Text className="text-[13px] leading-4 text-muted-foreground" numberOfLines={1}>
                {post.author.course}
              </Text>
            ) : null}
          </View>
        </Pressable>
      ) : null}

      {post.body ? <PostBody body={post.body} format={post.bodyFormat} /> : null}
      {post.linkPreview ? <LinkPreviewCard preview={post.linkPreview} /> : null}
      <PostImages images={post.images} onOpen={handleOpenImage} />
      {post.images.length > 0 ? (
        <ImageViewer
          source={{ uri: viewerImage ?? post.images[0] }}
          visible={openImage !== null}
          onClose={() => setOpenImage(null)}
          accessibilityLabel={post.title}
        />
      ) : null}
      <PostFiles files={post.files} />

      <View className="mt-3 flex-row items-center gap-5 border-b border-border pb-3">
        <VoteButton
          voted={post.hasVoted}
          count={post.upvotesCount}
          onPress={onVote}
          disabled={post.canParticipate === false}
        />
        <Pressable
          hitSlop={8}
          onPress={handleSave}
          className="h-8 flex-row items-center gap-1 active:opacity-50">
          <Ionicons
            name={saved ? 'bookmark' : 'bookmark-outline'}
            size={16}
            color={saved ? brand.ink : colors.grey}
          />
          <Text
            className={cn('text-[13px]', !saved && 'text-muted-foreground')}
            style={saved ? { color: brand.ink } : undefined}>
            {saved ? t('community.post.saved') : t('community.post.save')}
          </Text>
        </Pressable>
      </View>
      <SectionHeader
        className="mt-6"
        title={t('community.comment.title')}
        detail={post.commentsCount > 0 ? String(post.commentsCount) : null}
      />
    </View>
  );
});

/**
 * Campo de composição isolado: mantém `draft`, `isSending` e `problem` fora da tela
 * principal para que digitar nunca re-renderize a lista de comentários nem o post.
 */
const CommentComposer = memo(function CommentComposer({
  postId,
  replyTo,
  onClearReply,
  onReplySent,
}: {
  postId: Id<'posts'>;
  replyTo: Comment | null;
  onClearReply: () => void;
  onReplySent: (parentId: Id<'comments'> | undefined) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  const { bottom } = useSafeAreaInsets();
  const ensureGuidelines = useGuidelinesGate();
  const createComment = useAction(api.comments.create);
  const posthog = usePostHog();

  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const sending = useRef(false);
  const [problem, setProblem] = useState<string | null>(null);

  const send = async () => {
    if (!draft.trim() || isSending || sending.current) return;
    // Trava síncrona: toque duplo durante o sheet das regras não envia duas vezes.
    sending.current = true;
    setProblem(null);
    const parentId = replyTo ? (replyTo.parentCommentId ?? replyTo._id) : undefined;
    try {
      // Primeiro comentário neste aparelho: regras antes de enviar.
      if (!(await ensureGuidelines())) return;
      setIsSending(true);
      const result = await createComment({
        postId,
        parentCommentId: replyTo?._id,
        body: draft,
      });
      if (result.ok) {
        posthog.capture('comment_created');
        setDraft('');
        onClearReply();
        onReplySent(parentId);
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setProblem(moderationMessage(t, result.moderation));
      }
    } catch (error) {
      setProblem(communityErrorMessage(t, error));
    } finally {
      sending.current = false;
      setIsSending(false);
    }
  };

  return (
    <View
      className="border-t border-border bg-background px-4 pt-2"
      style={{ paddingBottom: Math.max(bottom, COMPOSER_BOTTOM_GAP) }}>
      {problem ? (
        <Text className="mb-2 text-[13px] leading-[18px] text-destructive">{problem}</Text>
      ) : null}
      {replyTo ? (
        <View className="mb-2 flex-row items-center justify-between">
          <Text className="text-[13px] text-muted-foreground" numberOfLines={1}>
            {t('community.comment.replyingTo', { name: replyTo.author?.displayName ?? '' })}
          </Text>
          <Pressable hitSlop={8} onPress={onClearReply}>
            <Ionicons name="close" size={16} color={colors.grey} />
          </Pressable>
        </View>
      ) : null}
      <View className="flex-row items-end gap-2">
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder={t('community.comment.placeholder')}
          placeholderTextColor={colors.grey}
          multiline
          maxLength={2000}
          className="max-h-32 min-h-10 flex-1 rounded-[20px] bg-card px-4 py-2.5 text-[17px] text-foreground"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('community.comment.send')}
          accessibilityState={{ disabled: !draft.trim() || isSending, busy: isSending }}
          disabled={!draft.trim() || isSending}
          onPress={send}
          className={cn(
            'h-10 w-10 items-center justify-center rounded-full',
            !draft.trim() && !isSending && 'opacity-40'
          )}
          style={{ backgroundColor: brand.fill }}>
          <View
            className={cn(isSending && 'opacity-0')}
            accessibilityElementsHidden={isSending}
            importantForAccessibility={isSending ? 'no-hide-descendants' : 'auto'}>
            <Ionicons name="arrow-up" size={18} color="#fff" />
          </View>
          {isSending ? (
            <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
              <ActivityIndicator
                color="#fff"
                size="small"
                accessibilityLabel={t('common.loading')}
              />
            </View>
          ) : null}
        </Pressable>
      </View>
    </View>
  );
});

const rootKeyExtractor = (root: RootComment) => root._id;

export const PostDetailsScreen = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  // `comment`: vindo de um push, rola até o comentário e destaca por um instante.
  const { id, comment: focusCommentId } = useLocalSearchParams<{ id: string; comment?: string }>();
  const postId = id as Id<'posts'>;

  const post = useQuery(api.posts.get, { postId });
  const comments = usePaginatedQuery(api.comments.listRootPaginated, post ? { postId } : 'skip', {
    initialNumItems: COMMENTS_PAGE_SIZE,
  });

  // Só consulta o comentário focado se veio por deep link e ainda não está nas páginas carregadas.
  const hasFocusedInPages = useMemo(() => {
    if (!focusCommentId) return true;
    return comments.results.some(
      (root) => root._id === focusCommentId || root.replies.some((r) => r._id === focusCommentId)
    );
  }, [focusCommentId, comments.results]);

  const focusedThread = useQuery(
    api.comments.getFocusedThread,
    post && focusCommentId && !hasFocusedInPages && comments.status !== 'LoadingFirstPage'
      ? { postId, commentId: focusCommentId }
      : 'skip'
  );

  const togglePostVote = useMutation(api.posts.toggleVote);
  const toggleSave = useMutation(api.posts.toggleSave);
  const removePost = useMutation(api.posts.remove);
  const removeComment = useMutation(api.comments.remove);
  const report = useMutation(api.reports.reportContent);
  const toggleBlock = useMutation(api.blocks.toggleBlock);
  const { confirm } = useActionSheet();
  const toast = useToast();

  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [expandedRoots, setExpandedRoots] = useState<Record<string, true>>({});

  // Se o comentário do push não estava na 1ª página, injeta no topo sem duplicar quando carregar depois.
  const roots = useMemo<RootComment[]>(() => {
    const list = comments.results;
    if (!focusedThread || hasFocusedInPages) return list;
    const existingIndex = list.findIndex((r) => r._id === focusedThread.root._id);
    if (existingIndex >= 0) {
      if (!focusedThread.reply) return list;
      const existing = list[existingIndex];
      if (existing.replies.some((r) => r._id === focusedThread.reply!._id)) return list;
      return list.map((item, idx) =>
        idx === existingIndex ? { ...item, replies: [...item.replies, focusedThread.reply!] } : item
      );
    }
    const synthetic: RootComment = {
      ...focusedThread.root,
      replies: focusedThread.reply ? [focusedThread.reply] : [],
      hasMoreReplies: false,
    };
    return [synthetic, ...list];
  }, [comments.results, focusedThread, hasFocusedInPages]);

  useAutoFillPagination({
    status: post ? comments.status : 'Exhausted',
    loadMore: comments.loadMore,
    visibleCount: roots.length,
    pageSize: COMMENTS_PAGE_SIZE,
    resetKey: postId,
  });

  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList<RootComment>>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const focusedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!focusCommentId || focusedRef.current === focusCommentId) return;
    if (comments.status === 'LoadingFirstPage') return;
    const index = roots.findIndex(
      (root) => root._id === focusCommentId || root.replies.some((r) => r._id === focusCommentId)
    );
    if (index < 0) return;
    focusedRef.current = focusCommentId;
    setHighlightedId(focusCommentId);
    const scroll = setTimeout(
      () =>
        listRef.current?.scrollToIndex({
          index,
          viewPosition: 0.3,
          animated: !isReduceMotionEnabled(),
        }),
      300
    );
    const fade = setTimeout(() => setHighlightedId(null), 2500);
    return () => {
      clearTimeout(scroll);
      clearTimeout(fade);
    };
  }, [focusCommentId, comments.status, roots]);

  const sendReport = useCallback(
    async (targetType: 'post' | 'comment', targetId: string, reason: ReportReason) => {
      try {
        const res = await report({ targetType, targetId, reason });
        toast.show({
          message: res.alreadyReported
            ? t('community.report.already')
            : t('community.report.thanksTitle'),
          icon: 'flag-outline',
        });
      } catch (error) {
        Alert.alert(t('common.error'), communityErrorMessage(t, error));
      }
    },
    [report, toast, t]
  );

  // Bloquear esconde tudo da pessoa (posts, comentários, salas); se for o autor do post, sai dele.
  const confirmBlock = useCallback(
    async (userId: Id<'users'>, isPostAuthor: boolean) => {
      const confirmed = await confirm({
        title: t('community.block.title'),
        message: t('community.block.message'),
        confirmLabel: t('community.block.confirm'),
        destructive: true,
      });
      if (!confirmed) return;
      try {
        await toggleBlock({ targetUserId: userId });
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        toast.show({ message: t('community.block.done'), icon: 'hand-left-outline' });
        if (isPostAuthor) router.back();
      } catch (error) {
        Alert.alert(t('common.error'), communityErrorMessage(t, error));
      }
    },
    [confirm, t, toggleBlock, toast]
  );

  // Apaga com "Desfazer": sai da tela e o post some das listas na hora; o servidor
  // só apaga (e libera os arquivos) quando o prazo de desfazer passa.
  const deletePost = useCallback(() => {
    router.back();
    toast.undoable({
      message: t('community.post.deleted'),
      hideId: postId,
      undo: () => {},
      commit: () => removePost({ postId }),
      onCommitError: (error) => Alert.alert(t('common.error'), communityErrorMessage(t, error)),
    });
  }, [toast, t, postId, removePost]);

  const handleVotePost = useCallback(() => togglePostVote({ postId }), [togglePostVote, postId]);
  const handleToggleSave = useCallback(() => toggleSave({ postId }), [toggleSave, postId]);
  const handleReportComment = useCallback(
    (commentId: Id<'comments'>, reason: ReportReason) => sendReport('comment', commentId, reason),
    [sendReport]
  );
  const handleBlockCommentAuthor = useCallback(
    (userId: Id<'users'>) => confirmBlock(userId, false),
    [confirmBlock]
  );
  // Comentário não tem "Desfazer": confirma antes.
  const handleDeleteComment = useCallback(
    async (commentId: Id<'comments'>) => {
      const confirmed = await confirm({
        title: t('community.comment.deleteTitle'),
        confirmLabel: t('community.comment.delete'),
        destructive: true,
      });
      if (!confirmed) return;
      try {
        await removeComment({ commentId });
        toast.show({ message: t('community.comment.deleted'), icon: 'trash-outline' });
      } catch (error) {
        Alert.alert(t('common.error'), communityErrorMessage(t, error));
      }
    },
    [confirm, removeComment, toast, t]
  );
  const handleExpandRoot = useCallback((rootId: Id<'comments'>) => {
    setExpandedRoots((prev) => ({ ...prev, [rootId]: true }));
  }, []);
  const handleClearReply = useCallback(() => setReplyTo(null), []);
  const handleReplySent = useCallback((parentId: Id<'comments'> | undefined) => {
    if (parentId) setExpandedRoots((prev) => ({ ...prev, [parentId]: true }));
  }, []);

  const handleLoadMore = useCallback(() => {
    if (comments.status === 'CanLoadMore') comments.loadMore(COMMENTS_PAGE_SIZE);
  }, [comments]);

  const renderItem = useCallback(
    ({ item }: { item: RootComment }) => (
      <ThreadBlock
        root={item}
        postId={postId}
        highlightedId={highlightedId}
        expanded={Boolean(expandedRoots[item._id])}
        onExpand={handleExpandRoot}
        onReply={setReplyTo}
        onReport={handleReportComment}
        onBlock={handleBlockCommentAuthor}
        onDelete={handleDeleteComment}
      />
    ),
    [
      postId,
      highlightedId,
      expandedRoots,
      handleExpandRoot,
      handleReportComment,
      handleBlockCommentAuthor,
      handleDeleteComment,
    ]
  );

  const header = useMemo(
    () =>
      post ? (
        <PostDetailsHeader post={post} onVote={handleVotePost} onToggleSave={handleToggleSave} />
      ) : undefined,
    [post, handleVotePost, handleToggleSave]
  );

  if (post === undefined) {
    return (
      <>
        {/* Mesmo botão da direita (inativo) que a tela carregada usa: sem ele o
            header monta outro layout e a seta de voltar vai parar no meio. */}
        <Stack.Screen
          options={{
            title: '',
            headerRight: () => (
              <View className="h-9 w-9 items-center justify-center opacity-30">
                <Ionicons name="ellipsis-horizontal" size={20} color={colors.foreground} />
              </View>
            ),
          }}
        />
        <PostSkeleton />
      </>
    );
  }

  if (post === null) {
    // Removido, oculto por denúncias, de autor bloqueado ou de sala de outro semestre.
    // O header é transparente: o conteúdo vai centralizado, não colado no topo.
    return (
      <>
        <Stack.Screen options={{ title: '', headerRight: () => null }} />
        <View className="flex-1 items-center justify-center bg-background px-8 pb-24">
          <Text className="text-center text-[20px] font-semibold">
            {t('community.post.unavailableTitle')}
          </Text>
          <Text className="mt-1.5 text-center text-[15px] leading-5 text-muted-foreground">
            {t('community.post.unavailable')}
          </Text>
          <Pressable
            hitSlop={10}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            className="mt-5 active:opacity-60">
            <Text className="text-[17px]" style={{ color: brand.ink }}>
              {t('common.back')}
            </Text>
          </Pressable>
        </View>
      </>
    );
  }

  return (
    <ReadOnlyPostContext.Provider value={post.canParticipate === false}>
      {/* Teclado medido no nativo, quadro a quadro, no iOS e no Android edge-to-edge (onde a
          janela não encolhe). O campo já reserva a área segura embaixo; com o teclado aberto
          ela fica atrás dele, então sai da conta para o campo encostar no teclado. */}
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: colors.background }}
        behavior="padding"
        automaticOffset
        keyboardVerticalOffset={-Math.max(insets.bottom - COMPOSER_BOTTOM_GAP, 0)}>
        <Stack.Screen
          options={{
            title: '',
            headerRight: () => (
              <DropdownMenu.Root>
                <DropdownMenu.Trigger>
                  <Pressable hitSlop={10} className="h-9 w-9 items-center justify-center">
                    <Ionicons name="ellipsis-horizontal" size={20} color={colors.foreground} />
                  </Pressable>
                </DropdownMenu.Trigger>
                <DropdownMenu.Content>
                  {post.isMine
                    ? [
                        ...(post.canEdit
                          ? [
                              <DropdownMenu.Item
                                key="edit"
                                onSelect={() =>
                                  router.push({ pathname: '/edit-post', params: { id: postId } })
                                }>
                                <DropdownMenu.ItemTitle>
                                  {t('community.post.edit')}
                                </DropdownMenu.ItemTitle>
                              </DropdownMenu.Item>,
                            ]
                          : []),
                        <DropdownMenu.Item key="delete" destructive onSelect={deletePost}>
                          <DropdownMenu.ItemTitle>
                            {t('community.post.delete')}
                          </DropdownMenu.ItemTitle>
                        </DropdownMenu.Item>,
                      ]
                    : moderationMenuItems(
                        t,
                        (reason) => sendReport('post', postId, reason),
                        post.author ? () => confirmBlock(post.author!._id, true) : undefined
                      )}
                </DropdownMenu.Content>
              </DropdownMenu.Root>
            ),
          }}
        />

        <FlatList
          {...LIST_PERF_PROPS}
          ref={listRef}
          data={roots}
          onScrollToIndexFailed={({ index, averageItemLength }) => {
            // Item ainda não medido: chega perto e tenta de novo.
            listRef.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
            setTimeout(
              () =>
                listRef.current?.scrollToIndex({
                  index,
                  viewPosition: 0.3,
                  animated: !isReduceMotionEnabled(),
                }),
              100
            );
          }}
          keyExtractor={rootKeyExtractor}
          ListHeaderComponent={header}
          renderItem={renderItem}
          onEndReachedThreshold={0.5}
          onEndReached={handleLoadMore}
          ListEmptyComponent={
            comments.status === 'LoadingFirstPage' ? (
              <View className="h-16 items-center justify-center">
                <ActivityIndicator color={colors.grey} />
              </View>
            ) : (
              <Text className="py-4 text-[15px] text-muted-foreground">
                {t('community.comment.empty')}
              </Text>
            )
          }
          ListFooterComponent={
            comments.status === 'LoadingMore' ? (
              <View className="h-16 items-center justify-center">
                <ActivityIndicator color={colors.grey} />
              </View>
            ) : undefined
          }
          contentInsetAdjustmentBehavior="automatic"
          contentContainerClassName="px-4 pt-2 pb-6"
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        />

        {post.canParticipate === false ? (
          <View
            className="border-t border-border px-4 pt-3"
            style={{ paddingBottom: Math.max(insets.bottom, 12) }}>
            <Text className="text-center text-[15px] leading-5 text-muted-foreground">
              {t('community.post.otherCampusReadOnly', {
                campus: CAMPUS_LABELS[post.campus as Campus] ?? '',
              })}
            </Text>
          </View>
        ) : (
          <CommentComposer
            postId={postId}
            replyTo={replyTo}
            onClearReply={handleClearReply}
            onReplySent={handleReplySent}
          />
        )}
      </KeyboardAvoidingView>
    </ReadOnlyPostContext.Provider>
  );
};

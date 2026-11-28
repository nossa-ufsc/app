import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useAction, useQuery } from 'convex/react';
import { useTranslation } from 'react-i18next';
import { usePostHog } from 'posthog-react-native';
import type { EnrichedMarkdownTextInputInstance } from 'react-native-enriched-markdown';
import type { FunctionReturnType } from 'convex/server';

import { api } from '@/convex/_generated/api';
import {
  countBodyChars,
  normalizeBlocks,
  serializeMarkdown,
  textWithLinks,
} from '@/convex/lib/markdown';
import { Text } from '@/ui/text';
import { useConfirmDiscard } from '@/utils/use-confirm-discard';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useToast } from '@/ui/toast';
import { communityErrorMessage, moderationMessage } from '../utils/community';
import { PostSkeleton } from '../components/post-skeleton';
import {
  BODY_MAX,
  ComposerProblem,
  composerTextProblem,
  PostComposer,
  useComposerHeader,
} from '../components/post-composer';

type Post = NonNullable<FunctionReturnType<typeof api.posts.get>>;

/** Mesma janela do servidor (`EDIT_GRACE_MS`): correção logo depois de publicar. */
const EDIT_GRACE_MS = 5 * 60 * 1000;

/**
 * Post de antes do markdown: o texto é literal. Vira markdown escapado para o editor não
 * transformar um `*` ou `#` digitado em formatação.
 */
const editableMarkdown = (post: Post) =>
  post.bodyFormat === 'markdown'
    ? post.body
    : serializeMarkdown(
        normalizeBlocks(
          post.body.split(/\n{2,}/).map((paragraph) => ({
            type: 'paragraph' as const,
            children: textWithLinks(paragraph, false),
          }))
        )
      );

/**
 * Edita título e texto de um post próprio. Anexos ficam como estão. O servidor modera de
 * novo; se reprovar, a versão no ar continua e o motivo aparece aqui.
 */
export const EditPostScreen = () => {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const post = useQuery(api.posts.get, id ? { postId: id } : 'skip');

  if (post === undefined) {
    return (
      <>
        <Stack.Screen options={{ title: t('community.editPost.title') }} />
        <PostSkeleton />
      </>
    );
  }
  if (post === null || !post.canEdit) {
    return (
      <>
        <Stack.Screen options={{ title: t('community.editPost.title') }} />
        <View className="flex-1 items-center justify-center bg-background px-8 pb-24">
          <Text className="text-center text-[17px] text-muted-foreground">
            {t('community.errors.NOT_EDITABLE')}
          </Text>
        </View>
      </>
    );
  }
  // O formulário monta uma vez com a versão aberta: atualizações do post (votos,
  // comentários) não mexem no que a pessoa está escrevendo.
  return <EditPostForm key={post._id} post={post} />;
};

const EditPostForm = ({ post }: { post: Post }) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const toast = useToast();
  const posthog = usePostHog();
  const editPost = useAction(api.posts.edit);
  const editorRef = useRef<EnrichedMarkdownTextInputInstance>(null);

  // A versão aberta: se outro aparelho salvar no meio, o servidor recusa (EDIT_CONFLICT).
  const [opened] = useState(() => ({
    revision: post.revision,
    title: post.title,
    body: editableMarkdown(post),
    // Dentro da janela de correção (e sem ninguém ter reagido), não aparece como "editado".
    // Só o aviso; quem decide é o servidor na hora de salvar.
    silent:
      !post.editedAt &&
      Date.now() - post.createdAt < EDIT_GRACE_MS &&
      post.commentsCount === 0 &&
      post.upvotesCount === 0,
  }));
  const [title, setTitle] = useState(post.title);
  const [body, setBody] = useState<string | null>(null);
  // O editor só manda o texto puro depois da primeira mudança: até lá, o tamanho do texto
  // aberto é o que o servidor já aceitou.
  const [bodyPlain, setBodyPlain] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const [problem, setProblem] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    []
  );

  const bodyLength = bodyPlain === null ? 0 : countBodyChars(bodyPlain);
  // `body` só existe depois que a pessoa mexe no texto (o editor não avisa na montagem).
  const dirty = title.trim() !== opened.title || (body !== null && body.trim() !== opened.body);
  const { cancel, leave } = useConfirmDiscard(dirty);
  const canSubmit = dirty && title.trim().length >= 3 && !isSubmitting && bodyLength <= BODY_MAX;

  const attachmentsCount = (post.imagesCount ?? post.images.length) + post.files.length;

  const submit = async () => {
    if (!canSubmit || submitting.current) return;
    submitting.current = true;
    setIsSubmitting(true);
    setProblem(null);
    try {
      const markdown = (await editorRef.current?.getMarkdown()) ?? body ?? opened.body;
      const textProblem =
        bodyPlain === null && markdown === opened.body
          ? null
          : composerTextProblem(t, { title, markdown, bodyPlain: bodyPlain ?? '' });
      if (textProblem) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setProblem(textProblem);
        return;
      }
      const result = await editPost({
        postId: post._id,
        title,
        body: markdown,
        expectedRevision: opened.revision,
      });
      if (result.ok) {
        if (!result.unchanged) {
          posthog.capture('post_edited', { silent: result.silent });
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({ message: t('community.editPost.saved'), icon: 'checkmark-circle-outline' });
        }
        // Saiu da tela no meio do envio: não volta mais uma.
        if (mounted.current) leave();
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setProblem(moderationMessage(t, result.moderation));
    } catch (error) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setProblem(communityErrorMessage(t, error));
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  const screenOptions = useComposerHeader({
    title: t('community.editPost.title'),
    actionLabel: t('community.editPost.save'),
    canSubmit,
    isSubmitting,
    onSubmit: submit,
    onCancel: () => (dirty ? cancel() : router.back()),
  });

  return (
    <>
      <Stack.Screen options={screenOptions} />
      <PostComposer
        editorRef={editorRef}
        context={
          <View className="flex-row items-center gap-1.5 px-4 pt-3">
            <Ionicons name="create-outline" size={14} color={colors.grey} />
            <Text className="flex-1 text-[13px] leading-[18px] text-muted-foreground">
              {opened.silent
                ? t('community.editPost.graceNote')
                : t('community.editPost.historyNote')}
            </Text>
          </View>
        }
        title={title}
        onChangeTitle={setTitle}
        initialBody={opened.body}
        onChangeBody={setBody}
        onChangeBodyPlain={setBodyPlain}
        bodyLength={bodyLength}
        disabled={isSubmitting}>
        {attachmentsCount > 0 ? (
          <View className="mt-3 flex-row items-center gap-1.5 px-4">
            <Ionicons name="attach-outline" size={14} color={colors.grey} />
            <Text className="text-[13px] text-muted-foreground">
              {t('community.editPost.attachmentsKept', { count: attachmentsCount })}
            </Text>
          </View>
        ) : null}
        {problem ? (
          <ComposerProblem title={t('community.editPost.notSaved')} message={problem} />
        ) : null}
      </PostComposer>
    </>
  );
};

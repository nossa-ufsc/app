import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text as RNText, ScrollView, View } from 'react-native';
import { Image } from '@/ui/image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as DropdownMenu from 'zeego/dropdown-menu';
import { useAction } from 'convex/react';
import { useTranslation } from 'react-i18next';
import { usePostHog } from 'posthog-react-native';
import { ConvexError } from 'convex/values';
import type { EnrichedMarkdownTextInputInstance } from 'react-native-enriched-markdown';

import { api } from '@/convex/_generated/api';
import { countBodyChars } from '@/convex/lib/markdown';
import { convex } from '@/utils/convex';
import { useConfirmDiscard } from '@/utils/use-confirm-discard';
import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { CAMPUS_LABELS } from '@/features/settings/utils/const';
import { getActiveSubjects } from '@/utils/subjects';
import { useGuidelinesGate } from '../hooks/use-guidelines-gate';
import { cn } from '@/utils/cn';
import {
  ATTACHMENT_LIMITS,
  DOCUMENT_TYPES,
  documentExtension,
  sanitizeFileName,
} from '@/convex/lib/attachmentRules';
import type { Id } from '@/convex/_generated/dataModel';
import {
  communityErrorMessage,
  formatBytes,
  GENERAL_FLAIRS,
  SUBJECT_FLAIRS,
  moderationMessage,
  uploadPostFile,
  uploadPostImage,
  uploadPostThumbnail,
  type PickedFile,
} from '../utils/community';
import { ToolbarIconButton } from '../components/markdown-editor';
import {
  BODY_MAX,
  ComposerProblem,
  composerTextProblem,
  PostComposer,
  useComposerHeader,
} from '../components/post-composer';

/** Abaixo da janela do cron de órfãos, com folga. */
const UPLOAD_REUSE_MS = 45 * 60 * 1000;

export const NewPostScreen = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const params = useLocalSearchParams<{ scope?: string; subjectCode?: string; flair?: string }>();
  // O post vai sempre para o fórum do campus de vínculo (o servidor decide).
  const campus = useEnvironmentStore((state) => state.homeCampus ?? state.campus);
  const subjects = useEnvironmentStore((state) => state.subjects);
  const activeSubjects = useMemo(() => getActiveSubjects(subjects ?? []), [subjects]);

  // Destino: o que veio da tela de origem (sala sem código = a primeira matéria), trocável aqui.
  const [subjectCode, setSubjectCode] = useState<string | null>(() =>
    params.scope === 'subject' ? (params.subjectCode ?? activeSubjects[0]?.code ?? null) : null
  );
  const scope = subjectCode ? 'subject' : 'general';
  const flairOptions: readonly string[] = scope === 'subject' ? SUBJECT_FLAIRS : GENERAL_FLAIRS;
  // Sem categoria escolhida, a moderação escolhe junto com a revisão do texto.
  const [flair, setFlair] = useState<string | undefined>(() =>
    params.flair && flairOptions.includes(params.flair) ? params.flair : undefined
  );
  const createPost = useAction(api.posts.create);
  const posthog = usePostHog();
  const ensureGuidelines = useGuidelinesGate();

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  /** Documentos que ficaram de fora ao escolher (tipo, tamanho ou quantidade). */
  const [refusedFiles, setRefusedFiles] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const editorRef = useRef<EnrichedMarkdownTextInputInstance>(null);
  // Texto puro do editor: conta como o servidor (sem marcação nem espaços) e sem ler
  // o markdown a cada tecla.
  const [bodyPlain, setBodyPlain] = useState('');
  const bodyLength = countBodyChars(bodyPlain);
  const bodyTooLong = bodyLength > BODY_MAX;
  // Trava síncrona: dois toques no mesmo quadro não disparam duas publicações.
  const submitting = useRef(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Anexos já enviados, para a nova tentativa não reenviar. Zera após o `create`: o
  // servidor apaga os anexos de publicação recusada.
  const uploaded = useRef(new Map<string, { storageId: Id<'_storage'>; uploadedAt: number }>());
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    []
  );

  const hasDraft =
    title.trim().length > 0 || body.trim().length > 0 || images.length > 0 || files.length > 0;
  const { cancel, leave } = useConfirmDiscard(hasDraft);

  const canSubmit = title.trim().length >= 3 && !isSubmitting && !bodyTooLong;
  const campusDestination = t('community.newPost.toCampus', {
    campus: campus ? CAMPUS_LABELS[campus] : '',
  });
  const destination =
    scope === 'subject'
      ? t('community.newPost.toSubject', { code: subjectCode })
      : campusDestination;

  const changeDestination = (code: string | null) => {
    if (code === subjectCode) return;
    Haptics.selectionAsync();
    setSubjectCode(code);
    setProblem(null);
    // Cada destino tem suas categorias; a escolhida só fica se existir no novo.
    const nextFlairs: readonly string[] = code ? SUBJECT_FLAIRS : GENERAL_FLAIRS;
    if (flair && !nextFlairs.includes(flair)) setFlair(undefined);
  };

  const imagesLeft = ATTACHMENT_LIMITS.imagesPerPost - images.length;
  const filesLeft = ATTACHMENT_LIMITS.filesPerPost - files.length;

  const pickImages = async () => {
    if (imagesLeft <= 0) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: 'images',
      quality: 0.7,
      allowsMultipleSelection: true,
      selectionLimit: imagesLeft,
      orderedSelection: true,
    });
    if (result.canceled) return;
    setImages((current) =>
      [...current, ...result.assets.map((asset) => asset.uri)].slice(
        0,
        ATTACHMENT_LIMITS.imagesPerPost
      )
    );
  };

  /** Documentos: confere tipo, tamanho e quantidade antes de aceitar (o servidor confere de novo). */
  const pickFiles = async () => {
    if (filesLeft <= 0) return;
    const result = await DocumentPicker.getDocumentAsync({
      type: Object.values(DOCUMENT_TYPES),
      multiple: true,
      copyToCacheDirectory: true,
    });
    if (result.canceled) return;

    const accepted: PickedFile[] = [];
    const refused: string[] = [];
    let total = files.reduce((sum, file) => sum + file.size, 0);
    for (const asset of result.assets) {
      const name = sanitizeFileName(asset.name);
      const size = asset.size ?? 0;
      const fits =
        !!documentExtension(name) &&
        size <= ATTACHMENT_LIMITS.fileMaxBytes &&
        files.length + accepted.length < ATTACHMENT_LIMITS.filesPerPost &&
        total + size <= ATTACHMENT_LIMITS.postMaxBytes;
      if (fits) {
        accepted.push({ uri: asset.uri, name, size });
        total += size;
      } else {
        refused.push(name || asset.name);
      }
    }
    setFiles((current) => [...current, ...accepted]);
    setRefusedFiles(refused);
  };

  const uploadOnce = async (key: string, upload: () => Promise<Id<'_storage'>>) => {
    const cached = uploaded.current.get(key);
    if (cached && Date.now() - cached.uploadedAt < UPLOAD_REUSE_MS) return cached.storageId;
    const storageId = await upload();
    uploaded.current.set(key, { storageId, uploadedAt: Date.now() });
    return storageId;
  };

  // Confere antes de subir anexos; limite de envio e suspensão só o servidor sabe.
  const precheck = async (markdown: string): Promise<string | null> => {
    const textProblem = composerTextProblem(t, { title, markdown, bodyPlain });
    if (textProblem) return textProblem;
    if (scope === 'subject' && subjectCode && images.length + files.length > 0) {
      const classroom = await convex.query(api.classrooms.getClassroomSummary, {
        subjectCode,
        previewLimit: 0,
      });
      if (!classroom) return t('community.errors.NOT_ENROLLED');
    }
    return null;
  };

  /** Envia os anexos um por um (arquivos grandes não disputam a conexão). */
  const uploadAttachments = async () => {
    const count = images.length + files.length;
    let done = 0;
    const tick = () => {
      done += 1;
      if (count > 1) setUploadProgress(t('community.newPost.uploading', { done, count }));
    };
    if (count > 1) setUploadProgress(t('community.newPost.uploading', { done: 0, count }));

    const imageIds: Id<'_storage'>[] = [];
    for (const uri of images) {
      imageIds.push(await uploadOnce(`image:${uri}`, () => uploadPostImage(uri)));
      tick();
    }
    // Pequena (~15 KB) e fora da contagem do progresso.
    const first = images[0];
    const thumbId = first
      ? await uploadOnce(`thumb:${first}`, () => uploadPostThumbnail(first))
      : undefined;
    const fileRefs: { storageId: Id<'_storage'>; name: string }[] = [];
    for (const file of files) {
      fileRefs.push({
        storageId: await uploadOnce(`file:${file.uri}`, () => uploadPostFile(file)),
        name: file.name,
      });
      tick();
    }
    return { imageIds, thumbId, fileRefs };
  };

  const submit = async () => {
    if (!canSubmit || submitting.current) return;
    submitting.current = true;
    // Primeira publicação neste aparelho: regras antes de qualquer envio. Se o aceite
    // falhar (rede, conta suspensa), mostra o erro e libera o botão.
    try {
      if (!(await ensureGuidelines())) {
        submitting.current = false;
        return;
      }
    } catch (error) {
      submitting.current = false;
      setProblem(communityErrorMessage(t, error));
      return;
    }
    setIsSubmitting(true);
    setProblem(null);
    let sent = false;
    try {
      // O editor não é controlado: lê o texto dele agora, não o último evento.
      const markdown = (await editorRef.current?.getMarkdown()) ?? body;
      const refused = await precheck(markdown);
      if (refused) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setProblem(refused);
        return;
      }
      const { imageIds, thumbId, fileRefs } = await uploadAttachments();
      sent = true;
      const result = await createPost({
        scope,
        subjectCode: scope === 'subject' ? (subjectCode ?? undefined) : undefined,
        flair,
        title,
        body: markdown,
        images: imageIds.length > 0 ? imageIds : undefined,
        thumb: thumbId,
        files: fileRefs.length > 0 ? fileRefs : undefined,
      });
      if (result.ok) {
        posthog.capture('post_created', { scope, flair: flair ?? 'auto' });
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        if (mounted.current) {
          leave(() => router.replace({ pathname: '/post/[id]', params: { id: result.postId } }));
        }
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      // O servidor apaga os anexos enviados; o rascunho fica e é reenviado ao publicar
      // de novo. Se a culpa foi de uma imagem, ela sai do rascunho.
      const { imageIndex } = result;
      if (imageIndex !== undefined) {
        setImages((current) => current.filter((_, i) => i !== imageIndex));
        setProblem(
          `${t('community.newPost.imageRemoved')} ${moderationMessage(t, result.moderation)}`
        );
      } else {
        setProblem(moderationMessage(t, result.moderation));
      }
    } catch (error) {
      // Algum anexo já não existe no servidor: a próxima tentativa sobe tudo de novo.
      if (error instanceof ConvexError && error.data?.code === 'NOT_FOUND') {
        uploaded.current.clear();
      }
      setProblem(communityErrorMessage(t, error));
    } finally {
      if (sent) uploaded.current.clear();
      submitting.current = false;
      setIsSubmitting(false);
      setUploadProgress(null);
    }
  };

  const screenOptions = useComposerHeader({
    title: t('community.newPost.title'),
    actionLabel: t('community.newPost.publish'),
    canSubmit,
    isSubmitting,
    onSubmit: submit,
    onCancel: cancel,
  });

  return (
    <>
      <Stack.Screen options={screenOptions} />
      <PostComposer
        editorRef={editorRef}
        context={
          <View className="flex-row flex-wrap items-center gap-2 px-4 pt-3">
            <DropdownMenu.Root>
              <DropdownMenu.Trigger>
                <Pressable
                  accessibilityLabel={t('community.newPost.destinationLabel')}
                  accessibilityValue={{ text: destination }}
                  disabled={isSubmitting}
                  hitSlop={6}
                  className="h-8 flex-row items-center gap-1.5 rounded-full bg-gray-500/10 px-3 active:opacity-60">
                  <Ionicons
                    name={scope === 'subject' ? 'school-outline' : 'people-outline'}
                    size={14}
                    color={colors.grey}
                  />
                  <RNText className="text-[13px] font-medium text-foreground" numberOfLines={1}>
                    {destination}
                  </RNText>
                  <Ionicons name="chevron-down" size={12} color={colors.grey} />
                </Pressable>
              </DropdownMenu.Trigger>
              <DropdownMenu.Content>
                <DropdownMenu.CheckboxItem
                  key="general"
                  value={scope === 'general'}
                  // Documentos só vão para salas de matéria.
                  disabled={files.length > 0}
                  onValueChange={() => changeDestination(null)}>
                  <DropdownMenu.ItemTitle>{campusDestination}</DropdownMenu.ItemTitle>
                  {files.length > 0 ? (
                    <DropdownMenu.ItemSubtitle>
                      {t('community.newPost.filesOnlyInRooms')}
                    </DropdownMenu.ItemSubtitle>
                  ) : null}
                </DropdownMenu.CheckboxItem>
                {activeSubjects.length > 0 ? (
                  <DropdownMenu.Group key="subjects">
                    {activeSubjects.map((subject) => (
                      <DropdownMenu.CheckboxItem
                        key={subject.id}
                        value={subjectCode === subject.code}
                        onValueChange={() => changeDestination(subject.code)}>
                        <DropdownMenu.ItemTitle>
                          {t('community.newPost.toSubject', { code: subject.code })}
                        </DropdownMenu.ItemTitle>
                        <DropdownMenu.ItemSubtitle>{subject.name}</DropdownMenu.ItemSubtitle>
                      </DropdownMenu.CheckboxItem>
                    ))}
                  </DropdownMenu.Group>
                ) : null}
              </DropdownMenu.Content>
            </DropdownMenu.Root>

            <DropdownMenu.Root>
              <DropdownMenu.Trigger>
                <Pressable
                  accessibilityLabel={t('community.newPost.flairLabel')}
                  disabled={isSubmitting}
                  hitSlop={6}
                  className="h-8 flex-row items-center gap-1.5 rounded-full bg-gray-500/10 px-3 active:opacity-60">
                  <Ionicons name="pricetag-outline" size={13} color={colors.grey} />
                  <RNText
                    className={cn(
                      'text-[13px] font-medium',
                      flair ? 'text-foreground' : 'text-muted-foreground'
                    )}
                    numberOfLines={1}>
                    {flair ? t(`community.flairs.${flair}`) : t('community.newPost.flairAuto')}
                  </RNText>
                  <Ionicons name="chevron-down" size={12} color={colors.grey} />
                </Pressable>
              </DropdownMenu.Trigger>
              <DropdownMenu.Content>
                <DropdownMenu.CheckboxItem
                  key="auto"
                  value={!flair}
                  onValueChange={() => setFlair(undefined)}>
                  <DropdownMenu.ItemTitle>
                    {t('community.newPost.flairAuto')}
                  </DropdownMenu.ItemTitle>
                  <DropdownMenu.ItemSubtitle>
                    {t('community.newPost.flairAutoHint')}
                  </DropdownMenu.ItemSubtitle>
                </DropdownMenu.CheckboxItem>
                {flairOptions.map((key) => (
                  <DropdownMenu.CheckboxItem
                    key={key}
                    value={flair === key}
                    onValueChange={() => setFlair(key)}>
                    <DropdownMenu.ItemTitle>{t(`community.flairs.${key}`)}</DropdownMenu.ItemTitle>
                  </DropdownMenu.CheckboxItem>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Root>
          </View>
        }
        title={title}
        onChangeTitle={setTitle}
        onChangeBody={setBody}
        onChangeBodyPlain={setBodyPlain}
        bodyLength={bodyLength}
        disabled={isSubmitting}
        toolbarTrailing={
          <>
            <ToolbarIconButton
              icon="image-outline"
              label={`${t('community.newPost.addImages')} (${images.length}/${ATTACHMENT_LIMITS.imagesPerPost})`}
              disabled={imagesLeft <= 0 || isSubmitting}
              onPress={pickImages}
            />
            {scope === 'subject' ? (
              <ToolbarIconButton
                icon="attach-outline"
                label={`${t('community.newPost.addFiles')} (${files.length}/${ATTACHMENT_LIMITS.filesPerPost})`}
                disabled={filesLeft <= 0 || isSubmitting}
                onPress={pickFiles}
              />
            ) : null}
          </>
        }>
        {images.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="mt-2"
            contentContainerClassName="gap-2 px-4">
            {images.map((uri, index) => (
              <View key={`${uri}-${index}`}>
                <Image
                  source={{ uri }}
                  className="h-24 w-24 rounded-xl"
                  contentFit="cover"
                  cachePolicy="none"
                />
                <Pressable
                  accessibilityLabel={t('common.remove')}
                  hitSlop={6}
                  disabled={isSubmitting}
                  onPress={() => setImages((current) => current.filter((_, i) => i !== index))}
                  className="absolute top-1 right-1 h-6 w-6 items-center justify-center rounded-full bg-black/60">
                  <Ionicons name="close" size={14} color="#fff" />
                </Pressable>
              </View>
            ))}
          </ScrollView>
        ) : null}

        {files.length > 0 ? (
          <View className="mx-4 mt-3 overflow-hidden rounded-xl bg-card">
            {files.map((file, index) => (
              <View
                key={`${file.uri}-${index}`}
                className={cn(
                  'h-14 flex-row items-center gap-3 pr-2 pl-4',
                  index > 0 && 'border-t border-border'
                )}>
                <Ionicons name="document-text-outline" size={20} color={colors.grey} />
                <View className="flex-1">
                  <Text className="text-[15px]" numberOfLines={1} ellipsizeMode="middle">
                    {file.name}
                  </Text>
                  {file.size > 0 ? (
                    <Text className="text-[13px] text-muted-foreground">
                      {formatBytes(file.size)}
                    </Text>
                  ) : null}
                </View>
                <Pressable
                  accessibilityLabel={t('common.remove')}
                  hitSlop={8}
                  disabled={isSubmitting}
                  onPress={() => setFiles((current) => current.filter((_, i) => i !== index))}
                  className="h-9 w-9 items-center justify-center">
                  <Ionicons name="close-circle" size={20} color={colors.grey} />
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}
        {refusedFiles.length > 0 ? (
          <Text className="mt-2 px-4 text-[13px] leading-[18px] text-destructive">
            {t('community.newPost.filesRefused', { names: refusedFiles.join(', ') })}
          </Text>
        ) : null}

        {uploadProgress ? (
          <Text className="mt-4 px-4 text-[15px] text-muted-foreground">{uploadProgress}</Text>
        ) : null}

        {problem ? (
          <ComposerProblem title={t('community.newPost.notPublished')} message={problem} />
        ) : null}
      </PostComposer>
    </>
  );
};

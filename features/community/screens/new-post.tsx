import { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from 'react-native';
import { Image } from '@/ui/image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { useAction, useMutation } from 'convex/react';
import { useTranslation } from 'react-i18next';
import { usePostHog } from 'posthog-react-native';
import { ConvexError } from 'convex/values';

import { api } from '@/convex/_generated/api';
import { extractLinks, LINK_LIMITS } from '@/convex/lib/links';
import { convex } from '@/utils/convex';
import { useConfirmDiscard } from '@/utils/use-confirm-discard';
import { Text } from '@/ui/text';
import { HeaderTextButton } from '@/ui/header-text-button';
import { useBrand } from '@/theme/brand';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { CAMPUS_LABELS } from '@/features/settings/utils/const';
import { useMyProfile } from '@/features/profile/hooks/use-my-profile';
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
  moderationMessage,
  uploadPostFile,
  uploadPostImage,
  uploadPostThumbnail,
  type PickedFile,
} from '../utils/community';

const TITLE_MAX = 140;
const BODY_MAX = 4000;
/** Abaixo da janela do cron de órfãos, com folga. */
const UPLOAD_REUSE_MS = 45 * 60 * 1000;

export const NewPostScreen = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  const params = useLocalSearchParams<{ scope?: string; subjectCode?: string }>();
  const scope = params.scope === 'subject' && params.subjectCode ? 'subject' : 'general';
  // O post vai sempre para o fórum do campus de vínculo (o servidor decide).
  const campus = useEnvironmentStore((state) => state.homeCampus ?? state.campus);
  const { profile } = useMyProfile();
  const createPost = useAction(api.posts.create);
  const posthog = usePostHog();
  const acceptGuidelines = useMutation(api.users.acceptGuidelines);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  /** Documentos que ficaram de fora ao escolher (tipo, tamanho ou quantidade). */
  const [refusedFiles, setRefusedFiles] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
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

  const needsGuidelines = !!profile && !profile.acceptedGuidelinesAt;
  const canSubmit = title.trim().length >= 3 && !isSubmitting;
  const destination =
    scope === 'subject'
      ? t('community.newPost.toSubject', { code: params.subjectCode })
      : t('community.newPost.toCampus', {
          campus: campus ? CAMPUS_LABELS[campus] : '',
        });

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
  const precheck = async (): Promise<string | null> => {
    if (extractLinks(`${title.trim()}\n${body.trim()}`).length > LINK_LIMITS.perPost) {
      return t('community.errors.TOO_MANY_LINKS');
    }
    if (scope === 'subject' && params.subjectCode && images.length + files.length > 0) {
      const classroom = await convex.query(api.classrooms.getClassroomSummary, {
        subjectCode: params.subjectCode,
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
    if (!canSubmit) return;
    setIsSubmitting(true);
    setProblem(null);
    let sent = false;
    try {
      if (needsGuidelines) await acceptGuidelines({});
      const refused = await precheck();
      if (refused) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setProblem(refused);
        return;
      }
      const { imageIds, thumbId, fileRefs } = await uploadAttachments();
      sent = true;
      const result = await createPost({
        scope,
        subjectCode: scope === 'subject' ? params.subjectCode : undefined,
        title,
        body,
        images: imageIds.length > 0 ? imageIds : undefined,
        thumb: thumbId,
        files: fileRefs.length > 0 ? fileRefs : undefined,
      });
      if (result.ok) {
        posthog.capture('post_created', { scope });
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
      setIsSubmitting(false);
      setUploadProgress(null);
    }
  };

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-background"
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen
        options={{
          title: t('community.newPost.title'),
          headerLeft: () => (
            <Pressable
              hitSlop={10}
              onPress={cancel}
              disabled={isSubmitting}
              className={cn(isSubmitting && 'opacity-40')}>
              <Text className="text-[17px]">{t('common.cancel')}</Text>
            </Pressable>
          ),
          headerRight: () => (
            <HeaderTextButton
              label={t('community.newPost.publish')}
              onPress={submit}
              disabled={!canSubmit}
              isLoading={isSubmitting}
            />
          ),
        }}
      />

      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="px-4 pt-4 pb-16"
        keyboardShouldPersistTaps="handled">
        <Text className="px-4 text-[13px] text-muted-foreground">{destination}</Text>

        <View className="mt-2 overflow-hidden rounded-xl bg-card">
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder={t('community.newPost.titlePlaceholder')}
            placeholderTextColor={colors.grey}
            maxLength={TITLE_MAX}
            className="border-b border-border px-4 py-3 text-[17px] font-semibold text-foreground"
          />
          <TextInput
            value={body}
            onChangeText={setBody}
            placeholder={t('community.newPost.bodyPlaceholder')}
            placeholderTextColor={colors.grey}
            maxLength={BODY_MAX}
            multiline
            textAlignVertical="top"
            className="min-h-40 px-4 py-3 text-[17px] leading-[22px] text-foreground"
          />
        </View>

        {images.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="mt-3"
            contentContainerClassName="gap-2">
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
          <View className="mt-3 overflow-hidden rounded-xl bg-card">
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

        <View className="mt-6 overflow-hidden rounded-xl bg-card">
          <Pressable
            onPress={pickImages}
            disabled={imagesLeft <= 0 || isSubmitting}
            className={cn(
              'h-11 flex-row items-center gap-2 px-4 active:bg-foreground/5',
              imagesLeft <= 0 && 'opacity-40'
            )}>
            <Ionicons name="image-outline" size={18} color={brand.ink} />
            <Text className="flex-1 text-[17px]" style={{ color: brand.ink }}>
              {t('community.newPost.addImages')}
            </Text>
            <Text className="text-[15px] text-muted-foreground">
              {images.length}/{ATTACHMENT_LIMITS.imagesPerPost}
            </Text>
          </Pressable>
          {scope === 'subject' ? (
            <Pressable
              onPress={pickFiles}
              disabled={filesLeft <= 0 || isSubmitting}
              className={cn(
                'h-11 flex-row items-center gap-2 border-t border-border px-4 active:bg-foreground/5',
                filesLeft <= 0 && 'opacity-40'
              )}>
              <Ionicons name="attach-outline" size={18} color={brand.ink} />
              <Text className="flex-1 text-[17px]" style={{ color: brand.ink }}>
                {t('community.newPost.addFiles')}
              </Text>
              <Text className="text-[15px] text-muted-foreground">
                {files.length}/{ATTACHMENT_LIMITS.filesPerPost}
              </Text>
            </Pressable>
          ) : null}
        </View>
        {refusedFiles.length > 0 ? (
          <Text className="mt-1.5 px-4 text-[13px] leading-[18px] text-destructive">
            {t('community.newPost.filesRefused', { names: refusedFiles.join(', ') })}
          </Text>
        ) : null}
        {scope === 'subject' ? (
          <Text className="mt-1.5 px-4 text-[13px] leading-[18px] text-muted-foreground">
            {t('community.newPost.filesHint')}
          </Text>
        ) : null}

        {uploadProgress ? (
          <Text className="mt-4 px-1 text-[15px] text-muted-foreground">{uploadProgress}</Text>
        ) : null}

        {problem ? (
          <View className="mt-4 px-1">
            <Text className="text-[15px] font-semibold text-destructive">
              {t('community.newPost.notPublished')}
            </Text>
            <Text className="mt-0.5 text-[15px] leading-5">{problem}</Text>
          </View>
        ) : null}

        <Text className="mt-4 px-4 text-[13px] leading-[18px] text-muted-foreground">
          {needsGuidelines ? t('community.newPost.guidelinesFirst') : t('community.newPost.rules')}
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

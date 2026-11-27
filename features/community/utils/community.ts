import { ConvexError } from 'convex/values';
import type { TFunction } from 'i18next';
import { convex } from '@/utils/convex';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { prepareImageUpload, prepareThumbnail } from '@/utils/prepare-image-upload';
import { DOCUMENT_TYPES, THUMB_SIDE, documentExtension } from '@/convex/lib/attachmentRules';

export const GENERAL_FLAIRS = [
  'duvidas',
  'ru-campus',
  'achados',
  'moradia',
  'caronas',
  'estagios',
  'extensao',
  'ideias-app',
  'geral',
] as const;

export const SUBJECT_FLAIRS = ['duvidas', 'materiais', 'provas', 'avisos', 'geral'] as const;

export type ModerationVerdict = {
  allowed: boolean;
  rule?:
    | 'harassment'
    | 'sexual'
    | 'political'
    | 'spam'
    | 'unsafe_link'
    | 'shortened_link'
    | 'unavailable';
};

/** Mensagem para quando a moderação barra uma publicação. */
export const moderationMessage = (t: TFunction, verdict: ModerationVerdict) =>
  t(`community.moderation.${verdict.rule ?? 'unavailable'}`);

/** Traduz os `ConvexError({ code })` do backend da comunidade. */
export const communityErrorMessage = (t: TFunction, error: unknown) => {
  if (error instanceof ConvexError && typeof error.data?.code === 'string') {
    return t(`community.errors.${error.data.code}`, { defaultValue: t('common.error') });
  }
  return t('community.errors.generic');
};

export const isGuidelinesError = (error: unknown) =>
  error instanceof ConvexError && error.data?.code === 'GUIDELINES_REQUIRED';

/** "agora", "há 5 min", "há 2 h", "há 3 d", "3 de dez." (Hermes não tem Intl.RelativeTimeFormat). */
export const timeAgo = (t: TFunction, timestamp: number) => {
  const minutes = Math.floor((Date.now() - timestamp) / 60000);
  if (minutes < 1) return t('community.time.now');
  if (minutes < 60) return t('community.time.minutes', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('community.time.hours', { count: hours });
  const days = Math.floor(hours / 24);
  if (days < 7) return t('community.time.days', { count: days });
  return new Date(timestamp).toLocaleDateString(getDateLocale(), {
    day: 'numeric',
    month: 'short',
  });
};

async function uploadBlob(blob: Blob, contentType: string): Promise<Id<'_storage'>> {
  const uploadUrl = await convex.mutation(api.posts.generateImageUploadUrl, {});
  const res = await fetch(uploadUrl, {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body: blob,
  });
  if (!res.ok) throw new Error(`Falha ao enviar arquivo (${res.status}).`);
  const { storageId } = (await res.json()) as { storageId: Id<'_storage'> };
  return storageId;
}

export const uploadPostImage = async (imageUri: string): Promise<Id<'_storage'>> => {
  // Redimensiona antes (até 1600px, JPEG): menos storage e menos banda para quem abre o feed.
  const resized = await prepareImageUpload(imageUri);
  return uploadBlob(await (await fetch(resized)).blob(), 'image/jpeg');
};

/** Miniatura da primeira imagem: é o que a lista de posts carrega. */
export const uploadPostThumbnail = async (imageUri: string): Promise<Id<'_storage'>> => {
  const thumb = await prepareThumbnail(imageUri, THUMB_SIDE);
  return uploadBlob(await (await fetch(thumb)).blob(), 'image/jpeg');
};

/** Documento escolhido no seletor, já validado por `documentExtension`. */
export type PickedFile = { uri: string; name: string; size: number };

export const uploadPostFile = async (file: PickedFile): Promise<Id<'_storage'>> => {
  const ext = documentExtension(file.name);
  if (!ext) throw new Error('Tipo de arquivo não aceito.');
  // O tipo sai da extensão: o seletor do Android às vezes diz `application/octet-stream`.
  return uploadBlob(await (await fetch(file.uri)).blob(), DOCUMENT_TYPES[ext]);
};

/** "850 KB", "2,4 MB". */
export const formatBytes = (bytes: number) => {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toLocaleString(getDateLocale(), { maximumFractionDigits: mb < 10 ? 1 : 0 })} MB`;
};

import { ConvexError } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';
import { fail } from './community';
import {
  ATTACHMENT_LIMITS,
  AVATAR_THUMB_MAX_BYTES,
  DOCUMENT_TYPES,
  IMAGE_TYPES,
} from './attachmentRules';

type UploadKind = Doc<'uploads'>['kind'];

const MB = 1024 * 1024;
const IMAGES = new Set<string>(IMAGE_TYPES);

/** O que cada tipo de upload aceita. O app redimensiona imagens e manda JPEG. */
const RULES: Record<UploadKind, { maxBytes: number; types: Set<string>; error: string }> = {
  avatar: { maxBytes: 2 * MB, types: IMAGES, error: 'INVALID_IMAGE' },
  avatarThumb: {
    maxBytes: AVATAR_THUMB_MAX_BYTES,
    types: new Set(['image/jpeg']),
    error: 'INVALID_IMAGE',
  },
  post: { maxBytes: ATTACHMENT_LIMITS.imageMaxBytes, types: IMAGES, error: 'INVALID_IMAGE' },
  postThumb: {
    maxBytes: ATTACHMENT_LIMITS.thumbMaxBytes,
    types: new Set(['image/jpeg']),
    error: 'INVALID_IMAGE',
  },
  event: { maxBytes: 5 * MB, types: IMAGES, error: 'INVALID_IMAGE' },
  postFile: {
    maxBytes: ATTACHMENT_LIMITS.fileMaxBytes,
    types: new Set<string>(Object.values(DOCUMENT_TYPES)),
    error: 'INVALID_FILE',
  },
};

/**
 * Vincula um arquivo recém-enviado a quem o enviou. Recusa arquivo de outra pessoa,
 * já usado, grande demais ou de tipo não aceito (pelo `Content-Type` declarado; o
 * conteúdo é conferido depois por `verifyAttachment`). Arquivos nunca vinculados são
 * apagados pelo cron `uploads.purgeOrphans`. Devolve tipo e tamanho do arquivo.
 */
export async function claimUpload(
  ctx: MutationCtx,
  storageId: Id<'_storage'>,
  ownerId: Id<'users'>,
  kind: UploadKind
) {
  const claimed = await ctx.db
    .query('uploads')
    .withIndex('by_storage', (q) => q.eq('storageId', storageId))
    .unique();
  if (claimed) return fail(claimed.ownerId === ownerId ? 'UPLOAD_IN_USE' : 'NOT_FOUND');

  const file = await ctx.db.system.get(storageId);
  if (!file) return fail('NOT_FOUND');
  // Recusado: a transação volta, então não dá para apagar aqui. Sai pelo
  // `uploads.discardUnclaimed` das actions ou pelo `purgeOrphans`.
  const rule = RULES[kind];
  if (!file.contentType || !rule.types.has(file.contentType) || file.size > rule.maxBytes) {
    return fail(rule.error);
  }

  await ctx.db.insert('uploads', { storageId, ownerId, kind, createdAt: Date.now() });
  return { contentType: file.contentType, size: file.size };
}

/** Apaga o arquivo e o vínculo (post reprovado, avatar trocado, evento recusado...). */
export async function releaseUpload(ctx: MutationCtx, storageId: Id<'_storage'>) {
  const claimed = await ctx.db
    .query('uploads')
    .withIndex('by_storage', (q) => q.eq('storageId', storageId))
    .unique();
  if (claimed) await ctx.db.delete(claimed._id);
  if (await ctx.db.system.get(storageId)) await ctx.storage.delete(storageId);
}

/** Todos os arquivos de um post (a imagem antiga, os anexos e as miniaturas). */
export const postStorageIds = (post: Doc<'posts'>): Id<'_storage'>[] => [
  ...(post.imageStorageId ? [post.imageStorageId] : []),
  ...attachmentStorageIds(post.attachments ?? []),
];

export const attachmentStorageIds = (
  attachments: NonNullable<Doc<'posts'>['attachments']>
): Id<'_storage'>[] =>
  attachments.flatMap((a) => (a.thumbStorageId ? [a.storageId, a.thumbStorageId] : [a.storageId]));

/** Erros de validação de anexo: só neles os arquivos enviados são apagados na hora. */
const UPLOAD_REJECTIONS = new Set([
  'INVALID_IMAGE',
  'INVALID_FILE',
  'TOO_MANY_ATTACHMENTS',
  'ATTACHMENTS_TOO_LARGE',
  'FILES_NOT_ALLOWED',
]);

export const isUploadRejection = (error: unknown) =>
  error instanceof ConvexError &&
  UPLOAD_REJECTIONS.has((error.data as { code?: string } | undefined)?.code ?? '');

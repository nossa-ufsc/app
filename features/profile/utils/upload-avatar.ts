import { convex } from '@/utils/convex';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { AVATAR_THUMB_SIDE } from '@/convex/lib/attachmentRules';
import { IMAGE_MAX_SIDE, prepareImageUpload, prepareThumbnail } from '@/utils/prepare-image-upload';

async function uploadJpeg(localUri: string): Promise<Id<'_storage'>> {
  const uploadUrl = await convex.mutation(api.users.generateAvatarUploadUrl, {});
  const blob = await (await fetch(localUri)).blob();
  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg' },
    body: blob,
  });
  if (!uploadRes.ok) {
    throw new Error(`Falha ao enviar avatar (${uploadRes.status}).`);
  }
  const { storageId } = (await uploadRes.json()) as { storageId: Id<'_storage'> };
  if (!storageId) {
    throw new Error('Convex Storage não retornou storageId do avatar.');
  }
  return storageId;
}

/**
 * Envia o avatar em dois tamanhos: a foto (512px) para o perfil e a miniatura para as
 * listas, onde ela aparece pequena e muitas vezes (feed, comentários, turma).
 */
export async function uploadProfileAvatar(imageUri: string): Promise<{
  avatarStorageId: Id<'_storage'>;
  avatarThumbStorageId: Id<'_storage'>;
}> {
  const [full, thumb] = await Promise.all([
    prepareImageUpload(imageUri, IMAGE_MAX_SIDE.avatar),
    prepareThumbnail(imageUri, AVATAR_THUMB_SIDE),
  ]);
  const avatarStorageId = await uploadJpeg(full);
  const avatarThumbStorageId = await uploadJpeg(thumb);
  return { avatarStorageId, avatarThumbStorageId };
}

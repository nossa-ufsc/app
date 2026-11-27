import { convex } from '@/utils/convex';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { prepareImageUpload } from '@/utils/prepare-image-upload';

/**
 * Envia uma imagem local (`uri` retornado pelo `expo-image-picker`) para o
 * Convex File Storage e devolve o `storageId` pronto para salvar no documento.
 */
export const uploadEventImage = async (imageUri: string): Promise<Id<'_storage'>> => {
  const uploadUrl = await convex.mutation(api.events.generateUploadUrl, {});
  const fileResponse = await fetch(await prepareImageUpload(imageUri));
  const blob = await fileResponse.blob();

  const uploadResponse = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'image/jpeg',
    },
    body: blob,
  });

  if (!uploadResponse.ok) {
    throw new Error(`Falha ao enviar imagem para o Convex (${uploadResponse.status}).`);
  }

  const { storageId } = (await uploadResponse.json()) as { storageId: Id<'_storage'> };
  if (!storageId) {
    throw new Error('Convex Storage não retornou storageId.');
  }

  return storageId;
};

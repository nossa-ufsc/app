import type { ImageSource } from '@/ui/image';

/**
 * Imagem padrão dos eventos, empacotada no app. Os pipelines (Agecom/ARA e Cheers)
 * gravam `image_url = ""` quando a fonte não tem imagem — antes apontavam para um
 * JPG no bucket do Supabase, que era baixado por todo mundo e estourava o egress.
 */
export const EVENT_FALLBACK_IMAGE: number = require('@/assets/images/event-fallback.jpg');

/** Fonte para `<Image>`: URL remota quando existe, senão a imagem padrão local. */
export const eventImageSource = (imageUrl: string | null | undefined): ImageSource =>
  imageUrl ? { uri: imageUrl } : EVENT_FALLBACK_IMAGE;

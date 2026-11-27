import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

/** Lado maior máximo: 1600px para posts/eventos, 512px para avatares. */
export const IMAGE_MAX_SIDE = { content: 1600, avatar: 512 } as const;

/**
 * Reduz uma imagem local para que o lado maior tenha no máximo `maxSide` px (sem ampliar
 * imagens menores) e recomprime em JPEG. Devolve a `uri` do novo arquivo, sempre `image/jpeg`.
 */
export async function prepareImageUpload(
  uri: string,
  maxSide: number = IMAGE_MAX_SIDE.content
): Promise<string> {
  let image = await ImageManipulator.manipulate(uri).renderAsync();
  if (Math.max(image.width, image.height) > maxSide) {
    const size = image.width >= image.height ? { width: maxSide } : { height: maxSide };
    image = await ImageManipulator.manipulate(image).resize(size).renderAsync();
  }
  const result = await image.saveAsync({ compress: 0.7, format: SaveFormat.JPEG });
  return result.uri;
}

/**
 * Miniatura para listas: o lado menor fica com `side` px (a lista recorta em quadrado),
 * JPEG mais comprimido. Fica na casa de 10–20 KB.
 */
export async function prepareThumbnail(uri: string, side: number): Promise<string> {
  let image = await ImageManipulator.manipulate(uri).renderAsync();
  if (Math.min(image.width, image.height) > side) {
    const size = image.width <= image.height ? { width: side } : { height: side };
    image = await ImageManipulator.manipulate(image).resize(size).renderAsync();
  }
  const result = await image.saveAsync({ compress: 0.6, format: SaveFormat.JPEG });
  return result.uri;
}

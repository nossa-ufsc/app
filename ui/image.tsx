import { Image as ExpoImage, type ImageProps as ExpoImageProps } from 'expo-image';
import { withUniwind } from 'uniwind';

const StyledExpoImage = withUniwind(ExpoImage);

export type ImageProps = ExpoImageProps & { className?: string };
export type ImageSource = ExpoImageProps['source'];

/**
 * Imagem do app (expo-image). Fica no cache de memória e de disco pela URL, que no
 * storage do Convex não muda: quem já viu a foto não a baixa de novo, e cada download a
 * menos é banda a menos no plano.
 *
 * Em listas, passe `recyclingKey` (a URL) para a célula reciclada não mostrar a imagem
 * anterior enquanto a nova carrega.
 */
export const Image = ({ cachePolicy = 'memory-disk', transition = 150, ...props }: ImageProps) => (
  <StyledExpoImage cachePolicy={cachePolicy} transition={transition} {...props} />
);

export { ExpoImage };

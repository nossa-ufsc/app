import { useState } from 'react';
import { Pressable } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { Text } from '@/ui/text';
import { Image } from '@/ui/image';
import { ImageViewer } from '@/ui/image-viewer';

/**
 * Cardápio publicado só como imagem (Blumenau): a imagem inteira na largura da
 * tela e, ao tocar, no visualizador em tela cheia (zoom e salvar).
 */
export const MenuImage = ({ uri }: { uri: string }) => {
  const { t } = useTranslation();
  const [ratio, setRatio] = useState(1.4);
  const [open, setOpen] = useState(false);

  return (
    <>
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={t('menu.imageMenu')}
        onPress={() => {
          Haptics.selectionAsync();
          setOpen(true);
        }}
        className="active:opacity-80">
        <Image
          source={{ uri }}
          contentFit="contain"
          onLoad={({ source }) =>
            source.width && source.height && setRatio(source.width / source.height)
          }
          className="w-full rounded-xl bg-card"
          style={{ aspectRatio: ratio, borderCurve: 'continuous' }}
        />
      </Pressable>
      <Text className="mt-2 px-4 text-center text-[13px] text-muted-foreground">
        {t('menu.imageHint')}
      </Text>

      <ImageViewer
        source={{ uri }}
        visible={open}
        onClose={() => setOpen(false)}
        accessibilityLabel={t('menu.imageMenu')}
      />
    </>
  );
};

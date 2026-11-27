import { useMemo } from 'react';
import { Pressable, View, type TextProps } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';

import type { api } from '@/convex/_generated/api';
import type { FunctionReturnType } from 'convex/server';
import { displayLink, splitLinks } from '@/convex/lib/links';
import { Text } from '@/ui/text';
import { useBrand } from '@/theme/brand';
import { useColorScheme } from '@/utils/use-color-scheme';

/**
 * Abre no navegador dentro do app (com a barra de endereço à mostra), não no app
 * externo: quem toca vê para onde foi e volta com um gesto.
 */
export const openLink = (href: string) => {
  Haptics.selectionAsync();
  WebBrowser.openBrowserAsync(href, {
    presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
  }).catch(() => {});
};

/**
 * Texto com os links destacados e tocáveis. Usa o mesmo extrator do servidor, então só
 * fica clicável o que passou pela checagem de links na publicação. O link aparece como
 * endereço (sem `https://`, cortado se for longo), nunca como texto disfarçado.
 */
export const LinkifiedText = ({ children, ...props }: TextProps & { children: string }) => {
  const brand = useBrand();
  const segments = useMemo(() => splitLinks(children), [children]);

  return (
    <Text {...props}>
      {segments.map((segment, index) =>
        segment.type === 'text' ? (
          segment.text
        ) : (
          <Text
            key={index}
            accessibilityRole="link"
            onPress={() => openLink(segment.href)}
            suppressHighlighting={false}
            style={{ color: brand.ink }}>
            {displayLink(segment.text)}
          </Text>
        )
      )}
    </Text>
  );
};

type LinkPreview = NonNullable<
  NonNullable<FunctionReturnType<typeof api.posts.get>>['linkPreview']
>;

/** Cartão da prévia do primeiro link: domínio, título e descrição. Sem imagem de terceiros. */
export const LinkPreviewCard = ({ preview }: { preview: LinkPreview }) => {
  const { colors } = useColorScheme();

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityHint={preview.domain}
      onPress={() => openLink(preview.url)}
      className="active:bg-foreground/5 mt-4 flex-row items-center gap-3 rounded-xl bg-card px-4 py-3">
      <View className="flex-1">
        <View className="flex-row items-center gap-1">
          <Ionicons name="globe-outline" size={13} color={colors.grey} />
          <Text className="shrink text-[13px] text-muted-foreground" numberOfLines={1}>
            {preview.siteName && preview.siteName.toLowerCase() !== preview.domain
              ? `${preview.siteName} · ${preview.domain}`
              : preview.domain}
          </Text>
        </View>
        <Text className="mt-0.5 text-[15px] font-semibold leading-5" numberOfLines={2}>
          {preview.title}
        </Text>
        {preview.description ? (
          <Text
            className="mt-0.5 text-[13px] leading-[18px] text-muted-foreground"
            numberOfLines={2}>
            {preview.description}
          </Text>
        ) : null}
      </View>
      <Ionicons name="open-outline" size={16} color={colors.grey} />
    </Pressable>
  );
};

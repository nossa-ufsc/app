import { useCallback, useMemo } from 'react';
import {
  EnrichedMarkdownText,
  type LinkPressEvent,
  type MarkdownStyle,
  type MarkdownTextInputStyle,
} from 'react-native-enriched-markdown';
import { useTranslation } from 'react-i18next';

import { safeHref } from '@/convex/lib/markdown';
import { useBrand } from '@/theme/brand';
import { useColorScheme } from '@/utils/use-color-scheme';
import { LinkifiedText, openLink } from './linkified-text';

/**
 * Leitura conservadora: o servidor só grava markdown canônico, e mesmo assim nada de
 * LaTeX, autolink do parser (o servidor já transformou os endereços em link), alertas do
 * GitHub ou sublinhado com `_`.
 */
export const MARKDOWN_FLAGS = {
  strikethrough: true,
  latexMath: false,
  underline: false,
  superscript: false,
  subscript: false,
  highlight: false,
  admonitions: false,
  hardSoftBreaks: false,
  preserveBlankLines: false,
} as const;

const SIZES = { body: 17, lineHeight: 24, h1: 22, h2: 20, h3: 18 } as const;

/** Estilos do markdown no tema atual (leitura e editor usam os mesmos). */
export const useMarkdownTheme = () => {
  const { colors, colorScheme } = useColorScheme();
  const brand = useBrand();

  return useMemo(() => {
    const text = colors.foreground;
    const heading = (fontSize: number) => ({
      fontSize,
      fontWeight: '700',
      color: text,
      marginTop: 4,
      marginBottom: 6,
      lineHeight: Math.round(fontSize * 1.3),
    });
    const spoilerColor = colorScheme === 'dark' ? colors.grey2 : colors.grey;

    const read: MarkdownStyle = {
      paragraph: {
        fontSize: SIZES.body,
        lineHeight: SIZES.lineHeight,
        color: text,
        marginTop: 0,
        marginBottom: 10,
      },
      h1: heading(SIZES.h1),
      h2: heading(SIZES.h2),
      h3: heading(SIZES.h3),
      list: {
        fontSize: SIZES.body,
        lineHeight: SIZES.lineHeight,
        color: text,
        bulletColor: colors.grey,
        markerColor: colors.grey,
        marginBottom: 10,
        itemSpacing: 2,
      },
      link: { color: brand.ink, underline: false },
      strong: { fontWeight: 'bold' },
      strikethrough: { color: colors.grey },
      spoiler: { color: spoilerColor, solid: { borderRadius: 4 } },
    };

    const input: MarkdownTextInputStyle = {
      link: { color: brand.ink, underline: false },
      spoiler: { color: text, backgroundColor: brand.tint },
      h1: { fontSize: SIZES.h1, fontWeight: '700', color: text },
      h2: { fontSize: SIZES.h2, fontWeight: '700', color: text },
      h3: { fontSize: SIZES.h3, fontWeight: '700', color: text },
      list: { itemSpacing: 2 },
    };

    return { read, input, sizes: SIZES };
  }, [brand, colorScheme, colors]);
};

/**
 * Corpo do post. Posts de antes do markdown seguem como texto com links. Só abre
 * endereço `http(s)` que passe pela mesma regra do servidor: um markdown que escapasse
 * da reescrita não leva a `javascript:` nem a outro esquema.
 */
export const PostBody = ({ body, format }: { body: string; format: 'markdown' | 'plain' }) => {
  const { t } = useTranslation();
  const theme = useMarkdownTheme();

  const onLinkPress = useCallback(({ url }: LinkPressEvent) => {
    const href = safeHref(url);
    if (href) openLink(href);
  }, []);

  if (format !== 'markdown') {
    return <LinkifiedText className="mt-4 text-[17px] leading-6">{body}</LinkifiedText>;
  }

  return (
    <EnrichedMarkdownText
      markdown={body}
      flavor="commonmark"
      md4cFlags={MARKDOWN_FLAGS}
      markdownStyle={theme.read}
      containerStyle={{ marginTop: 16 }}
      onLinkPress={onLinkPress}
      spoilerOverlay="particles"
      enableBlockContextMenu={false}
      selectionMenuConfig={{
        copy: { label: t('community.markdown.copy') },
        copyAsMarkdown: { enabled: false },
        copyImageUrl: { enabled: false },
      }}
    />
  );
};

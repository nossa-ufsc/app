import {
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import {
  EnrichedMarkdownTextInput,
  type EnrichedMarkdownTextInputInstance,
  type StyleState,
} from 'react-native-enriched-markdown';
import { useTranslation } from 'react-i18next';

import { displayLink } from '@/convex/lib/links';
import { safeHref } from '@/convex/lib/markdown';
import { Text } from '@/ui/text';
import { useBrand } from '@/theme/brand';
import { useColorScheme } from '@/utils/use-color-scheme';
import { cn } from '@/utils/cn';
import { useMarkdownTheme } from './post-markdown';

export type MarkdownEditorRef = RefObject<EnrichedMarkdownTextInputInstance | null>;
export type Selection = { start: number; end: number };

/**
 * Campo de texto com markdown (nativo, sem WebView). Não é controlado: o texto sai por
 * `onChangeMarkdown`. O servidor reescreve o que chegar, então aqui é só conforto: o
 * menu de seleção oferece o que o fórum mostra (sem sublinhado) e o link sai pela barra.
 */
export const MarkdownEditor = ({
  ref,
  placeholder,
  defaultValue,
  editable = true,
  onChangeMarkdown,
  onChangeText,
  onChangeState,
  onChangeSelection,
  onFocus,
  onBlur,
}: {
  ref: MarkdownEditorRef;
  placeholder: string;
  /** Markdown inicial (edição). Só vale na montagem: o editor não é controlado. */
  defaultValue?: string;
  editable?: boolean;
  onChangeMarkdown: (markdown: string) => void;
  /** Texto sem marcação, para contar o tamanho. */
  onChangeText: (text: string) => void;
  onChangeState: (state: StyleState) => void;
  onChangeSelection: (selection: Selection) => void;
  onFocus?: () => void;
  onBlur?: () => void;
}) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  const theme = useMarkdownTheme();

  return (
    <EnrichedMarkdownTextInput
      ref={ref}
      placeholder={placeholder}
      defaultValue={defaultValue}
      placeholderTextColor={colors.grey}
      editable={editable}
      multiline
      scrollEnabled={false}
      autoCapitalize="sentences"
      cursorColor={brand.ink}
      selectionColor={brand.ink}
      markdownStyle={theme.input}
      markdownShortcuts={{ heading: true, unorderedList: true, orderedList: true }}
      // Endereços viram link no servidor, pela mesma regra que decide o que é clicável.
      linkRegex={null}
      formatMenuConfig={{
        bold: { label: t('community.markdown.bold') },
        italic: { label: t('community.markdown.italic') },
        strikethrough: { label: t('community.markdown.strikethrough') },
        spoiler: { label: t('community.markdown.spoiler') },
        underline: { enabled: false },
        link: { enabled: false },
      }}
      selectionMenuConfig={{
        format: { label: t('community.markdown.format') },
        copyAsMarkdown: { enabled: false },
      }}
      onChangeMarkdown={onChangeMarkdown}
      onChangeText={onChangeText}
      onChangeState={onChangeState}
      onChangeSelection={onChangeSelection}
      onFocus={onFocus}
      onBlur={onBlur}
      style={{
        minHeight: 180,
        fontSize: theme.sizes.body,
        lineHeight: theme.sizes.lineHeight,
        color: colors.foreground,
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: 24,
      }}
    />
  );
};

const ToolButton = ({
  icon,
  label,
  active,
  disabled,
  onPress,
}: {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  label: string;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) => {
  const { colors } = useColorScheme();
  const brand = useBrand();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active, disabled: !!disabled }}
      disabled={disabled}
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      hitSlop={4}
      className={cn('h-9 w-9 items-center justify-center rounded-lg', disabled && 'opacity-40')}
      style={active ? { backgroundColor: brand.tint } : undefined}>
      <MaterialCommunityIcons
        name={icon}
        size={22}
        color={active ? brand.ink : colors.foreground}
      />
    </Pressable>
  );
};

/**
 * Barra fixa acima do teclado: formatação à esquerda (rola se faltar espaço) e, à
 * direita, o que a tela quiser (anexos). O link troca a barra por um campo de endereço.
 */
export const MarkdownToolbar = ({
  editorRef,
  state,
  focused,
  selection,
  disabled,
  trailing,
}: {
  editorRef: MarkdownEditorRef;
  /** Estado do texto no cursor (o editor só manda depois da primeira mudança). */
  state: StyleState | null;
  /** O editor está com o foco: a formatação vale para ele. */
  focused: boolean;
  selection: Selection;
  disabled?: boolean;
  trailing?: ReactNode;
}) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  // Seleção e estado do link guardados ao abrir o campo: com o foco no endereço, o
  // editor perde a seleção e deixa de mandar o estado.
  const [linking, setLinking] = useState<(Selection & { isLink: boolean }) | null>(null);
  const [url, setUrl] = useState('');
  const [invalid, setInvalid] = useState(false);
  const urlInput = useRef<ComponentRef<typeof TextInput>>(null);

  const run = (action: (editor: EnrichedMarkdownTextInputInstance) => void) => {
    const editor = editorRef.current;
    if (!editor) return;
    // Focar de novo um editor já focado reaplica o estilo do texto antes do cursor e
    // desfaz o que o botão acabou de ligar/desligar.
    if (!focused) editor.focus();
    action(editor);
  };

  const startLink = () => {
    // A seleção se perde quando o foco vai para o campo do endereço: guarda antes.
    const isLink = !!state?.link.isActive;
    setLinking({ ...selection, isLink });
    setUrl(isLink ? state!.link.destination : '');
    setInvalid(false);
    setTimeout(() => urlInput.current?.focus(), 50);
  };

  const closeLink = (refocus = true) => {
    setLinking(null);
    setUrl('');
    setInvalid(false);
    if (refocus) editorRef.current?.focus();
  };

  // Voltou para o texto sem confirmar: a seleção guardada já não vale.
  useEffect(() => {
    if (focused) {
      setLinking(null);
      setUrl('');
      setInvalid(false);
    }
  }, [focused]);

  const confirmLink = () => {
    const editor = editorRef.current;
    const range = linking;
    if (!editor || !range) return;
    if (!url.trim()) {
      // Campo vazio num link existente: tira o link.
      if (range.isLink) {
        editor.focus();
        editor.setSelection(range.start, range.end);
        editor.removeLink();
      }
      closeLink(!range.isLink);
      return;
    }
    const href = safeHref(url);
    if (!href) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setInvalid(true);
      return;
    }
    editor.focus();
    if (range.end > range.start || range.isLink) {
      editor.setSelection(range.start, range.end);
      editor.setLink(href);
    } else {
      editor.setSelection(range.start, range.end);
      editor.insertLink(displayLink(href), href);
    }
    setLinking(null);
    setUrl('');
  };

  if (linking && !disabled) {
    return (
      <View className="border-t border-border bg-background px-3 py-2">
        <View className="flex-row items-center gap-2">
          <Ionicons name="link-outline" size={18} color={colors.grey} />
          <TextInput
            ref={urlInput}
            value={url}
            onChangeText={(value) => {
              setUrl(value);
              setInvalid(false);
            }}
            placeholder={t('community.markdown.linkPlaceholder')}
            placeholderTextColor={colors.grey}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="done"
            onSubmitEditing={confirmLink}
            className="h-9 flex-1 text-[16px] text-foreground"
          />
          <Pressable hitSlop={8} onPress={() => closeLink()} accessibilityRole="button">
            <Text className="text-[16px] text-muted-foreground">{t('common.cancel')}</Text>
          </Pressable>
          <Pressable hitSlop={8} onPress={confirmLink} accessibilityRole="button">
            <Text className="text-[16px] font-semibold" style={{ color: brand.ink }}>
              {t('community.markdown.addLink')}
            </Text>
          </Pressable>
        </View>
        {invalid ? (
          <Text className="mt-1 pl-7 text-[13px] text-destructive">
            {t('community.markdown.linkInvalid')}
          </Text>
        ) : null}
      </View>
    );
  }

  const off = disabled || !focused;
  return (
    <View className="flex-row items-center border-t border-border bg-background py-1.5">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
        contentContainerClassName="items-center gap-0.5 px-2">
        <ToolButton
          icon="format-bold"
          label={t('community.markdown.bold')}
          active={state?.bold.isActive}
          disabled={off}
          onPress={() => run((e) => e.toggleBold())}
        />
        <ToolButton
          icon="format-italic"
          label={t('community.markdown.italic')}
          active={state?.italic.isActive}
          disabled={off}
          onPress={() => run((e) => e.toggleItalic())}
        />
        <ToolButton
          icon="format-strikethrough-variant"
          label={t('community.markdown.strikethrough')}
          active={state?.strikethrough.isActive}
          disabled={off}
          onPress={() => run((e) => e.toggleStrikethrough())}
        />
        <ToolButton
          icon="format-header-pound"
          label={t('community.markdown.heading')}
          active={state?.heading.isActive}
          disabled={off}
          onPress={() => run((e) => e.toggleHeading(2))}
        />
        <ToolButton
          icon="format-list-bulleted"
          label={t('community.markdown.bulletList')}
          active={state?.unorderedList.isActive}
          disabled={off}
          onPress={() => run((e) => e.toggleUnorderedList())}
        />
        <ToolButton
          icon="format-list-numbered"
          label={t('community.markdown.numberedList')}
          active={state?.orderedList.isActive}
          disabled={off}
          onPress={() => run((e) => e.toggleOrderedList())}
        />
        <ToolButton
          icon="link-variant"
          label={t('community.markdown.link')}
          active={state?.link.isActive}
          disabled={off}
          onPress={startLink}
        />
        <ToolButton
          icon="eye-off-outline"
          label={t('community.markdown.spoiler')}
          active={state?.spoiler.isActive}
          disabled={off}
          onPress={() => run((e) => e.toggleSpoiler())}
        />
      </ScrollView>
      {trailing ? (
        <View className="flex-row items-center gap-0.5 border-l border-border pr-2 pl-1">
          {trailing}
        </View>
      ) : null}
    </View>
  );
};

/** Botão de ícone no mesmo tamanho da barra, para os anexos. */
export const ToolbarIconButton = ({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) => {
  const brand = useBrand();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      className={cn('h-9 w-9 items-center justify-center rounded-lg', disabled && 'opacity-40')}>
      <Ionicons name={icon} size={22} color={brand.ink} />
    </Pressable>
  );
};

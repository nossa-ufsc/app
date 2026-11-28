import { useCallback, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Platform, Pressable, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView, KeyboardStickyView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { EnrichedMarkdownTextInputInstance, StyleState } from 'react-native-enriched-markdown';
import { useTranslation } from 'react-i18next';

import type { TFunction } from 'i18next';

import { extractLinks, LINK_LIMITS } from '@/convex/lib/links';
import { countBodyChars, MARKDOWN_LIMITS } from '@/convex/lib/markdown';
import { HeaderTextButton } from '@/ui/header-text-button';
import { Text } from '@/ui/text';
import { cn } from '@/utils/cn';
import { useColorScheme } from '@/utils/use-color-scheme';
import { MarkdownEditor, MarkdownToolbar, type Selection } from './markdown-editor';

export const TITLE_MAX = 140;
/** Conta o texto sem marcação, como o servidor. */
export const BODY_MAX = 4000;
/** O contador aparece perto do limite. */
const BODY_COUNTER_FROM = BODY_MAX * 0.8;

/**
 * Header do composer (Cancelar · título · ação). Estável: recriar o botão a cada tecla
 * faz o react-native-screens trocar a view nativa no meio do toque. Com o teclado aberto,
 * tocar na ação confirma a palavra do corretor (onChangeText → re-render) e o primeiro
 * toque se perdia.
 */
export const useComposerHeader = ({
  title,
  actionLabel,
  canSubmit,
  isSubmitting,
  onSubmit,
  onCancel,
}: {
  title: string;
  actionLabel: string;
  canSubmit: boolean;
  isSubmitting: boolean;
  onSubmit: () => void;
  onCancel: () => void;
}) => {
  const { t } = useTranslation();
  const submitRef = useRef(onSubmit);
  submitRef.current = onSubmit;
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;

  const headerLeft = useCallback(
    () => (
      <Pressable
        hitSlop={10}
        onPress={() => cancelRef.current()}
        disabled={isSubmitting}
        // No Android o título fica colado à esquerda ("CancelarNovo post"): respiro.
        style={Platform.OS === 'android' ? { marginRight: 16 } : undefined}
        className={cn(isSubmitting && 'opacity-40')}>
        <Text className="text-[17px]">{t('common.cancel')}</Text>
      </Pressable>
    ),
    [isSubmitting, t]
  );
  const headerRight = useCallback(
    () => (
      <HeaderTextButton
        label={actionLabel}
        onPress={() => submitRef.current()}
        disabled={!canSubmit}
        isLoading={isSubmitting}
      />
    ),
    [actionLabel, canSubmit, isSubmitting]
  );
  return useMemo(() => ({ title, headerLeft, headerRight }), [title, headerLeft, headerRight]);
};

/**
 * Confere o texto antes de enviar (o servidor confere de verdade): tamanho e uma
 * estimativa de links (endereços à mostra e links com texto).
 */
export function composerTextProblem(
  t: TFunction,
  { title, markdown, bodyPlain }: { title: string; markdown: string; bodyPlain: string }
): string | null {
  if (markdown.length > MARKDOWN_LIMITS.sourceMax || countBodyChars(bodyPlain) > BODY_MAX) {
    return t('community.errors.BODY_LENGTH');
  }
  const masked = markdown.match(/(?<!\\)\]\(/g)?.length ?? 0;
  const linkCount = Math.max(extractLinks(`${title.trim()}\n${bodyPlain}`).length, masked);
  return linkCount > LINK_LIMITS.perPost ? t('community.errors.TOO_MANY_LINKS') : null;
}

/** "Não publicado" com o motivo (moderação, limite, rede). */
export const ComposerProblem = ({ title, message }: { title: string; message: string }) => (
  <View className="mt-4 px-4">
    <Text className="text-[15px] font-semibold text-destructive">{title}</Text>
    <Text className="mt-0.5 text-[15px] leading-5">{message}</Text>
  </View>
);

/**
 * Campos do post (título e texto com markdown) e a barra de formatação colada no teclado.
 * Usado para publicar e para editar; o que muda (destino, anexos, envio) fica com a tela.
 *
 * Teclado medido no nativo (react-native-keyboard-controller): funciona igual no sheet do
 * iPhone, no iPad (teclado físico só com a faixa de atalhos) e no Android edge-to-edge,
 * onde a janela não encolhe. A rolagem mantém o cursor à vista acima da barra; a barra anda
 * junto com o teclado, quadro a quadro.
 */
export const PostComposer = ({
  editorRef,
  context,
  title,
  onChangeTitle,
  initialBody,
  onChangeBody,
  onChangeBodyPlain,
  bodyLength,
  disabled,
  children,
  toolbarTrailing,
}: {
  editorRef: RefObject<EnrichedMarkdownTextInputInstance | null>;
  /** Linha acima do título: para onde vai ou o que está sendo editado. */
  context: ReactNode;
  title: string;
  onChangeTitle: (title: string) => void;
  /** Texto inicial (edição). O editor não é controlado: só vale na montagem. */
  initialBody?: string;
  onChangeBody: (markdown: string) => void;
  onChangeBodyPlain: (text: string) => void;
  bodyLength: number;
  disabled: boolean;
  /** Embaixo do texto: anexos, progresso, problema. */
  children?: ReactNode;
  /** À direita da barra de formatação (botões de anexo). */
  toolbarTrailing?: ReactNode;
}) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const insets = useSafeAreaInsets();
  const [styleState, setStyleState] = useState<StyleState | null>(null);
  const [selection, setSelection] = useState<Selection>({ start: 0, end: 0 });
  const [bodyFocused, setBodyFocused] = useState(false);
  // Altura da barra: a rolagem deixa o cursor acima dela, não só do teclado.
  const [toolbarHeight, setToolbarHeight] = useState(52);
  const bodyTooLong = bodyLength > BODY_MAX;

  return (
    <View className="flex-1 bg-background">
      <KeyboardAwareScrollView
        style={{ flex: 1 }}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: 40 }}
        bottomOffset={toolbarHeight + 28}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive">
        {context}

        <TextInput
          value={title}
          onChangeText={onChangeTitle}
          placeholder={t('community.newPost.titlePlaceholder')}
          placeholderTextColor={colors.grey}
          maxLength={TITLE_MAX}
          multiline
          submitBehavior="submit"
          returnKeyType="next"
          onSubmitEditing={() => editorRef.current?.focus()}
          editable={!disabled}
          className="px-4 pt-2 pb-3 text-[22px] leading-7 font-bold text-foreground"
        />
        <View className="mx-4 h-px bg-border" />

        <MarkdownEditor
          ref={editorRef}
          placeholder={t('community.newPost.bodyPlaceholder')}
          defaultValue={initialBody}
          editable={!disabled}
          onChangeMarkdown={onChangeBody}
          onChangeText={onChangeBodyPlain}
          onChangeState={setStyleState}
          onChangeSelection={setSelection}
          onFocus={() => setBodyFocused(true)}
          onBlur={() => setBodyFocused(false)}
        />

        {bodyLength >= BODY_COUNTER_FROM ? (
          <Text
            className={cn(
              'px-4 text-right text-[13px]',
              bodyTooLong ? 'text-destructive' : 'text-muted-foreground'
            )}>
            {bodyLength}/{BODY_MAX}
          </Text>
        ) : null}

        {children}
      </KeyboardAwareScrollView>

      {/* Fechado: respeita a área segura embaixo. Aberto: encosta no teclado. */}
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
        <View
          onLayout={(event) => setToolbarHeight(event.nativeEvent.layout.height - insets.bottom)}
          style={{ paddingBottom: insets.bottom }}
          className="bg-background">
          <MarkdownToolbar
            editorRef={editorRef}
            state={bodyFocused ? styleState : null}
            focused={bodyFocused}
            selection={selection}
            disabled={disabled}
            trailing={toolbarTrailing}
          />
        </View>
      </KeyboardStickyView>
    </View>
  );
};

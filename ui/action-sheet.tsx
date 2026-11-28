import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Pressable, View, Keyboard } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { BottomSheetModalProvider, BottomSheetView } from '@gorhom/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { Text } from '@/ui/text';
import { Sheet, useSheetRef } from '@/ui/bottom-sheet';
import { useBrand } from '@/theme/brand';
import { useColorScheme } from '@/utils/use-color-scheme';

type IconName = keyof typeof Ionicons.glyphMap;

export type SheetAction = {
  label: string;
  icon?: IconName;
  destructive?: boolean;
  /** Marca a opção atual numa escolha (campus, idioma…). */
  selected?: boolean;
  onPress: () => void | Promise<void>;
};

export type ActionSheetOptions = {
  title?: string;
  /** Linha de contexto embaixo do título: data, autor, o que a ação vai fazer. */
  message?: string;
  /** Selo em azul com um dado concreto ("3 colegas confirmaram"). */
  badge?: { label: string; icon?: IconName };
  /** Itens só de leitura, com ícone (regras, o que vai acontecer). */
  points?: { label: string; icon: IconName }[];
  /** Ação principal, em botão cheio. */
  primary?: SheetAction;
  /** Demais ações, em lista agrupada. */
  actions?: SheetAction[];
  /** Mostra um "Cancelar" em texto no fim (para confirmações). */
  cancel?: boolean;
  onCancel?: () => void;
};

export type ConfirmOptions = {
  title: string;
  message?: string;
  points?: ActionSheetOptions['points'];
  confirmLabel: string;
  destructive?: boolean;
};

type ActionSheetApi = {
  show: (options: ActionSheetOptions) => void;
  /** Confirmação de algo que não dá pra desfazer. Resolve `false` se fechar sem escolher. */
  confirm: (options: ConfirmOptions) => Promise<boolean>;
};

const ActionSheetContext = createContext<ActionSheetApi | null>(null);

export const useActionSheet = () => {
  const api = useContext(ActionSheetContext);
  if (!api) throw new Error('useActionSheet precisa de um <ActionSheetProvider> acima.');
  return api;
};

/**
 * Sheet de ações com contexto, no lugar do action sheet / Alert do sistema.
 * Um provider na raiz (usa o BottomSheetModalProvider de lá, para empilhar com
 * os outros sheets). Telas apresentadas como modal nativo precisam do próprio
 * provider com `ownPortal` (o sheet da raiz ficaria por baixo do modal).
 */
const DESTRUCTIVE_FILL = 'rgb(186, 26, 26)';

export const ActionSheetProvider = ({
  children,
  ownPortal = false,
}: {
  children: ReactNode;
  ownPortal?: boolean;
}) => {
  const sheetRef = useSheetRef();
  const [options, setOptions] = useState<ActionSheetOptions | null>(null);
  // A ação escolhida roda depois do sheet fechar, para que ela possa abrir outro sheet.
  const pendingRef = useRef<SheetAction['onPress'] | null>(null);
  const cancelRef = useRef<(() => void) | undefined>(undefined);

  const show = useCallback(
    (next: ActionSheetOptions) => {
      // Com o teclado aberto o sheet nasceria por baixo dele.
      Keyboard.dismiss();
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      pendingRef.current = null;
      // Outro sheet ainda aberto (toque duplo): o anterior conta como cancelado, senão
      // quem esperava o `confirm` dele ficaria pendurado para sempre.
      const previousCancel = cancelRef.current;
      cancelRef.current = next.onCancel;
      previousCancel?.();
      setOptions(next);
      sheetRef.current?.present();
    },
    [sheetRef]
  );

  const confirm = useCallback(
    ({ title, message, points, confirmLabel, destructive }: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        show({
          title,
          message,
          points,
          primary: { label: confirmLabel, destructive, onPress: () => resolve(true) },
          cancel: true,
          onCancel: () => resolve(false),
        });
      }),
    [show]
  );

  const choose = (action: SheetAction) => {
    pendingRef.current = action.onPress;
    sheetRef.current?.dismiss();
  };

  const handleDismiss = () => {
    const pending = pendingRef.current;
    const onCancel = cancelRef.current;
    pendingRef.current = null;
    cancelRef.current = undefined;
    if (pending) pending();
    else onCancel?.();
  };

  const api = useMemo(() => ({ show, confirm }), [show, confirm]);

  const sheet = (
    <Sheet ref={sheetRef} enableDynamicSizing stackBehavior="push" onDismiss={handleDismiss}>
      <BottomSheetView>
        {options ? <SheetBody options={options} onChoose={choose} /> : null}
      </BottomSheetView>
    </Sheet>
  );

  return (
    <ActionSheetContext.Provider value={api}>
      {ownPortal ? (
        <BottomSheetModalProvider>
          {children}
          {sheet}
        </BottomSheetModalProvider>
      ) : (
        <>
          {children}
          {sheet}
        </>
      )}
    </ActionSheetContext.Provider>
  );
};

const SheetBody = ({
  options,
  onChoose,
}: {
  options: ActionSheetOptions;
  onChoose: (action: SheetAction) => void;
}) => {
  const { t } = useTranslation();
  const { bottom } = useSafeAreaInsets();
  const brand = useBrand();
  const { colors } = useColorScheme();
  const { title, message, badge, points, primary, actions = [], cancel } = options;

  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: Math.max(bottom, 16) }}>
      {title ? <Text className="text-[22px] leading-7 font-bold">{title}</Text> : null}
      {message ? (
        <Text className="mt-1 text-[15px] leading-5 text-muted-foreground">{message}</Text>
      ) : null}
      {badge ? (
        <View
          className="mt-3 flex-row items-center gap-1.5 self-start rounded-full px-2.5 py-1"
          style={{ backgroundColor: brand.tint }}>
          {badge.icon ? <Ionicons name={badge.icon} size={13} color={brand.ink} /> : null}
          <Text className="text-[13px]" style={{ color: brand.ink }}>
            {badge.label}
          </Text>
        </View>
      ) : null}

      {points && points.length > 0 ? (
        <View className="mt-4 gap-3">
          {points.map((point) => (
            <View key={point.label} className="flex-row items-center gap-3">
              <Ionicons name={point.icon} size={20} color={colors.grey} />
              <Text className="flex-1 text-[15px] leading-5">{point.label}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {primary ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => onChoose(primary)}
          className="mt-5 flex-row items-center justify-center gap-2 rounded-xl py-3.5 active:opacity-80"
          style={{
            // Fundo cheio pede vermelho forte com texto branco; o `destructive` do Android
            // escuro é claro (feito para texto) e deixaria o rótulo ilegível.
            backgroundColor: primary.destructive ? DESTRUCTIVE_FILL : brand.fill,
            borderCurve: 'continuous',
          }}>
          {primary.icon ? <Ionicons name={primary.icon} size={18} color="#fff" /> : null}
          <Text className="text-[17px] font-semibold text-white">{primary.label}</Text>
        </Pressable>
      ) : null}

      {actions.length > 0 ? (
        <View
          className="overflow-hidden rounded-xl"
          style={{
            marginTop: primary ? 12 : title || message ? 20 : 8,
            backgroundColor: colors.grey6,
            borderCurve: 'continuous',
          }}>
          {actions.map((action, index) => {
            const tint = action.destructive ? colors.destructive : brand.ink;
            return (
              <View key={`${action.label}-${index}`}>
                {index > 0 ? (
                  <View className="h-px bg-border" style={{ marginLeft: action.icon ? 48 : 16 }} />
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: action.selected }}
                  onPress={() => onChoose(action)}
                  className="min-h-[50px] flex-row items-center gap-3 px-4 py-3 active:opacity-60">
                  {action.icon ? <Ionicons name={action.icon} size={20} color={tint} /> : null}
                  <Text
                    className="flex-1 text-[17px]"
                    style={action.destructive ? { color: colors.destructive } : undefined}>
                    {action.label}
                  </Text>
                  {action.selected ? (
                    <Ionicons name="checkmark" size={20} color={brand.ink} />
                  ) : null}
                </Pressable>
              </View>
            );
          })}
        </View>
      ) : null}

      {cancel ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => onChoose({ label: '', onPress: () => options.onCancel?.() })}
          className="mt-2 items-center py-3.5 active:opacity-60">
          <Text className="text-[17px]" style={{ color: brand.ink }}>
            {t('common.cancel')}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
};

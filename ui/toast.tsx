import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Pressable, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import Animated, { Easing, FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { create } from 'zustand';

import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';

type IconName = keyof typeof Ionicons.glyphMap;

type ToastOptions = {
  message: string;
  icon?: IconName;
  action?: { label: string; onPress: () => void };
  /** ms; padrão 5 s com ação, 3 s sem. */
  duration?: number;
  /** Roda quando o toast some sem a ação ter sido tocada (tempo, outro toast, app em segundo plano). */
  onExpire?: () => void;
};

export type UndoableOptions = {
  message: string;
  icon?: IconName;
  /** Desfaz o que já foi feito na tela. */
  undo: () => void;
  /**
   * Efetiva a ação depois que o prazo de desfazer passa (ex.: apagar no servidor).
   * Enquanto não roda, o id em `hideId` fica escondido das listas.
   */
  commit?: () => Promise<unknown> | void;
  hideId?: string;
  onCommitError?: (error: unknown) => void;
};

type ToastApi = {
  show: (options: ToastOptions) => void;
  /** Faz a ação na hora e oferece "Desfazer" por alguns segundos. */
  undoable: (options: UndoableOptions) => void;
};

/** Itens apagados com "Desfazer" pendente: as listas escondem antes do servidor confirmar. */
const usePendingRemovalsStore = create<{
  ids: Record<string, true>;
  add: (id: string) => void;
  remove: (id: string) => void;
}>((set) => ({
  ids: {},
  add: (id) => set((s) => ({ ids: { ...s.ids, [id]: true } })),
  remove: (id) =>
    set((s) => {
      const { [id]: _, ...rest } = s.ids;
      return { ids: rest };
    }),
}));

export const usePendingRemovals = () => {
  const ids = usePendingRemovalsStore((s) => s.ids);
  return useCallback((id: string) => Boolean(ids[id]), [ids]);
};

/** Assinatura granular por id: apagar 1 item não re-renderiza todos os cards das listas. */
export const useIsPendingRemoval = (id: string) =>
  usePendingRemovalsStore((s) => Boolean(s.ids[id]));

const ToastContext = createContext<ToastApi | null>(null);

export const useToast = () => {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast precisa de um <ToastProvider> acima.');
  return api;
};

type ActiveToast = ToastOptions & { key: number };

export const ToastProvider = ({ children }: { children: ReactNode }) => {
  const { t } = useTranslation();
  const [toast, setToast] = useState<ActiveToast | null>(null);
  const toastRef = useRef<ActiveToast | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Tira o toast atual; se `expired`, roda o onExpire (efetiva a ação pendente). */
  const clear = useCallback((expired: boolean) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    const current = toastRef.current;
    toastRef.current = null;
    setToast(null);
    if (expired) current?.onExpire?.();
  }, []);

  const show = useCallback(
    (options: ToastOptions) => {
      clear(true);
      const next = { ...options, key: Date.now() };
      toastRef.current = next;
      setToast(next);
      timerRef.current = setTimeout(
        () => clear(true),
        options.duration ?? (options.action ? 5000 : 3000)
      );
    },
    [clear]
  );

  const undoable = useCallback(
    ({ message, icon, undo, commit, hideId, onCommitError }: UndoableOptions) => {
      const pending = usePendingRemovalsStore.getState();
      if (hideId) pending.add(hideId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      show({
        message,
        icon: icon ?? 'trash-outline',
        action: {
          label: t('common.undo'),
          onPress: () => {
            if (hideId) pending.remove(hideId);
            undo();
          },
        },
        onExpire: async () => {
          try {
            await commit?.();
          } catch (error) {
            onCommitError?.(error);
          } finally {
            if (hideId) usePendingRemovalsStore.getState().remove(hideId);
          }
        },
      });
    },
    [show, t]
  );

  // Indo pro segundo plano, efetiva o que estiver pendente (o app pode ser encerrado).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' && toastRef.current) clear(true);
    });
    return () => sub.remove();
  }, [clear]);

  const api = useMemo(() => ({ show, undoable }), [show, undoable]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {toast ? <ToastView key={toast.key} toast={toast} onAction={() => clear(false)} /> : null}
    </ToastContext.Provider>
  );
};

const ToastView = ({ toast, onAction }: { toast: ActiveToast; onAction: () => void }) => {
  const { bottom } = useSafeAreaInsets();
  const { colorScheme } = useColorScheme();
  return (
    <View pointerEvents="box-none" className="absolute inset-x-0" style={{ bottom: bottom + 64 }}>
      <Animated.View
        entering={FadeInDown.duration(220).easing(Easing.out(Easing.cubic))}
        exiting={FadeOutDown.duration(180)}
        accessibilityLiveRegion="polite"
        className="mx-4 flex-row items-center gap-3 rounded-2xl px-4 py-3.5"
        style={{
          backgroundColor: colorScheme === 'dark' ? 'rgb(58,58,60)' : 'rgb(28,28,30)',
          borderCurve: 'continuous',
          shadowColor: '#000',
          shadowOpacity: 0.25,
          shadowRadius: 16,
          shadowOffset: { width: 0, height: 6 },
        }}>
        {toast.icon ? <Ionicons name={toast.icon} size={18} color="#fff" /> : null}
        <Text className="flex-1 text-[15px] text-white" numberOfLines={2}>
          {toast.message}
        </Text>
        {toast.action ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={12}
            onPress={() => {
              Haptics.selectionAsync();
              toast.action?.onPress();
              onAction();
            }}
            className="active:opacity-60">
            <Text className="text-[15px] font-semibold" style={{ color: '#7DB0F2' }}>
              {toast.action.label}
            </Text>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
};

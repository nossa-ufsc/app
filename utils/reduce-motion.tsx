import { useSyncExternalStore } from 'react';
import { AccessibilityInfo, LayoutAnimation, type LayoutAnimationConfig } from 'react-native';
// Valor lido pelo Reanimated na abertura do app (síncrono): evita um quadro animado antes da
// resposta assíncrona do AccessibilityInfo. Renomeado porque não é um hook de verdade.
import {
  ReduceMotion,
  ReducedMotionConfig,
  useReducedMotion as readReducedMotionAtLaunch,
} from 'react-native-reanimated';

/**
 * "Reduzir movimento" (iOS) / "Remover animações" (Android), acompanhando mudanças com o app
 * aberto. O `useReducedMotion` do Reanimated só lê o valor da abertura e não re-renderiza.
 */
const atLaunch = readReducedMotionAtLaunch();
let enabled = atLaunch;
const listeners = new Set<() => void>();

const update = (value: boolean) => {
  if (value === enabled) return;
  enabled = value;
  listeners.forEach((listener) => listener());
};

AccessibilityInfo.isReduceMotionEnabled()
  .then(update)
  .catch(() => {});
AccessibilityInfo.addEventListener('reduceMotionChanged', update);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const isReduceMotionEnabled = () => enabled;

export const useReduceMotion = () => useSyncExternalStore(subscribe, isReduceMotionEnabled);

/** `LayoutAnimation.configureNext` que não anima com "reduzir movimento" ligado. */
export const animateNextLayout = (
  config: LayoutAnimationConfig = LayoutAnimation.Presets.easeInEaseOut
) => {
  if (!enabled) LayoutAnimation.configureNext(config);
};

/** Transição de tela: troca deslizes por um fade simples com "reduzir movimento". */
export const useStackAnimation = <T extends string>(animation: T): T | 'fade' =>
  useReduceMotion() ? 'fade' : animation;

/**
 * Faz todas as animações do Reanimated (withTiming, withSpring, entering/exiting…) seguirem a
 * configuração ao vivo, não só a da abertura. Montar uma vez na raiz.
 */
export function ReduceMotionSync() {
  const reduce = useReduceMotion();
  // igual ao da abertura, o Reanimated já sabe sozinho (e não loga o aviso de override em dev)
  if (reduce === atLaunch) return null;
  return <ReducedMotionConfig mode={reduce ? ReduceMotion.Always : ReduceMotion.Never} />;
}

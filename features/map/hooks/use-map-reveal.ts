import { useEffect, useRef, useState } from 'react';
import { Animated } from 'react-native';

/** Atraso do spinner após o foco: quem abre rápido não vê o spinner piscar. */
const LOADER_DELAY_MS = 150;

/** Entrada suave do mapa: spinner atrasado enquanto carrega, depois fade-in do 3D. */
export function useMapReveal(ready: boolean, focused: boolean) {
  const mapOpacity = useRef(new Animated.Value(0)).current;
  const loaderOpacity = useRef(new Animated.Value(0)).current;
  const [loaderGone, setLoaderGone] = useState(false);

  useEffect(() => {
    if (ready) {
      Animated.parallel([
        Animated.timing(mapOpacity, { toValue: 1, duration: 220, useNativeDriver: true }),
        Animated.timing(loaderOpacity, { toValue: 0, duration: 160, useNativeDriver: true }),
      ]).start(({ finished }) => {
        if (finished) setLoaderGone(true);
      });
      return;
    }
    if (!focused) return;
    const timer = setTimeout(() => {
      Animated.timing(loaderOpacity, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    }, LOADER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [ready, focused, mapOpacity, loaderOpacity]);

  return { mapOpacity, loaderOpacity, loaderGone };
}

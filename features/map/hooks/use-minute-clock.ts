import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';

/**
 * Hora atual que muda só na virada do minuto (a tela só mostra minutos) e só com a aba visível e o
 * app em primeiro plano: a tela do mapa não re-renderiza à toa escondida nem a cada 30 s.
 */
export function useMinuteClock() {
  const [now, setNow] = useState(() => new Date());

  useFocusEffect(
    useCallback(() => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const stop = () => {
        if (timer) clearTimeout(timer);
        timer = null;
      };
      const tick = () => {
        const d = new Date();
        // mesmo minuto: devolve o estado anterior (sem re-render)
        setNow((prev) =>
          Math.floor(prev.getTime() / 60_000) === Math.floor(d.getTime() / 60_000) ? prev : d
        );
        stop();
        timer = setTimeout(tick, 60_000 - (d.getTime() % 60_000) + 50);
      };
      tick();
      const sub = AppState.addEventListener('change', (s) => (s === 'active' ? tick() : stop()));
      return () => {
        stop();
        sub.remove();
      };
    }, [])
  );

  return now;
}

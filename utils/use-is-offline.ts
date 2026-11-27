import { useEffect, useState } from 'react';
import { useConvexConnectionState } from 'convex/react';
import { isConvexConfigured } from '@/utils/convex';

/**
 * `true` quando o Convex está sem WebSocket há mais de `graceMs`. A carência evita
 * piscar o aviso na abertura do app e em trocas rápidas de rede (Wi-Fi → 4G): o
 * cliente reconecta sozinho e as queries voltam sem ninguém precisar fazer nada.
 */
export const useIsOffline = (graceMs = 4000) => {
  const { isWebSocketConnected } = useConvexConnectionState();
  const disconnected = isConvexConfigured && !isWebSocketConnected;
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    if (!disconnected) {
      setOffline(false);
      return;
    }
    const timer = setTimeout(() => setOffline(true), graceMs);
    return () => clearTimeout(timer);
  }, [disconnected, graceMs]);

  return offline;
};

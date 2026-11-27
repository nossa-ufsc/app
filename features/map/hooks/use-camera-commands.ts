import { useCallback, useRef, useState } from 'react';

import type { CameraCommand, CameraCommandInput } from '../types';

/**
 * Fila de um comando de câmera para o mapa. Cada envio ganha um `nonce` novo, então repetir o
 * mesmo comando (ex.: "norte" duas vezes) também chega ao motor.
 */
export function useCameraCommands() {
  const [command, setCommand] = useState<CameraCommand | null>(null);
  const nonce = useRef(0);
  const send = useCallback((c: CameraCommandInput) => {
    setCommand({ ...c, nonce: ++nonce.current } as CameraCommand);
  }, []);
  return { command, send };
}

import { useCallback, useRef, useState } from 'react';

import type { CampusMap3DHandle } from '../dom/campus-map-3d';

/**
 * Ref do mapa DOM e a versão da ponte: `version` muda quando o mapa (re)registra o ref (montou ou a
 * WebView recarregou), sinal para reenviar os dados grandes. Zero = ainda não dá para chamar.
 */
export function useMapBridge() {
  const ref = useRef<CampusMap3DHandle>(null);
  const [version, setVersion] = useState(0);
  const onBridge = useCallback(() => setVersion((n) => n + 1), []);
  return { ref, version, onBridge };
}

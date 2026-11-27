import { memo, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Campus } from '@/types';
import { useEnvironmentStore } from '@/utils/use-environment-store';

import { CAMPUS_MAP_UNITS } from '../data/units';
import CampusMap3D from '../dom/campus-map-3d';
import { useMapPrewarmStore } from '../hooks/use-map-prewarm';

const MemoCampusMap3D = memo(CampusMap3D);

const IDLE_DELAY_MS = 1800;
const NOOP = () => {};
const WARM_INSETS = { top: 0, bottom: 0 };
const WARM_DOM_PROPS = {
  style: { width: 1, height: 1, backgroundColor: 'transparent' },
  useExpoDOMWebView: false,
  scrollEnabled: false,
  bounces: false,
  overScrollMode: 'never' as const,
};

/**
 * Pré-aquece o processo da WebView e o cache do bundle do mapa (`three.js` + JSON do campus)
 * quando a Home já estabilizou, apenas para quem abriu o mapa recentemente.
 *
 * Em `NativeTabs`, a WebView real dentro da aba Mapa só recebe `didMoveToWindow` no iOS no
 * primeiro toque na aba. Montar este aquecedor invisível na janela ativa (sem criar contexto
 * WebGL nem cena 3D) aquece o processo WebKit e o cache antes do toque, e desmonta assim que
 * a aba Mapa é aberta.
 */
export const MapPrewarmer = memo(function MapPrewarmer() {
  const campus = useEnvironmentStore((s) => s.campus) ?? Campus.FLORIANOPOLIS;
  const eligible = useMapPrewarmStore((s) => s.eligible);
  const openedThisSession = useMapPrewarmStore((s) => s.openedThisSession);
  const [idleReady, setIdleReady] = useState(false);

  const unit = useMemo(() => CAMPUS_MAP_UNITS.find((u) => u.campus === campus) ?? null, [campus]);
  const shouldMount = eligible && !openedThisSession && !!unit;

  useEffect(() => {
    if (!shouldMount) {
      setIdleReady(false);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const raf = requestAnimationFrame(() => {
      timer = setTimeout(() => setIdleReady(true), IDLE_DELAY_MS);
    });
    return () => {
      cancelAnimationFrame(raf);
      if (timer) clearTimeout(timer);
    };
  }, [shouldMount]);

  if (!shouldMount || !idleReady || !unit) return null;

  return (
    <View pointerEvents="none" style={styles.hidden} collapsable={false}>
      <MemoCampusMap3D
        warmOnly
        unitKey={unit.key}
        dark={false}
        reduceMotion={false}
        filter="all"
        selection={null}
        route={null}
        user={null}
        insets={WARM_INSETS}
        command={null}
        etaRequest={null}
        homeFocus={null}
        active={false}
        onReady={NOOP}
        onSelect={NOOP}
        onRoute={NOOP}
        onEtas={NOOP}
        onError={NOOP}
        onBridge={NOOP}
        dom={WARM_DOM_PROPS}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  hidden: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
    overflow: 'hidden',
  },
});

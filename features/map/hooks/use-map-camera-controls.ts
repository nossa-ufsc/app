import { useCallback, useState, type RefObject } from 'react';

import type { CampusMap3DHandle } from '../dom/campus-map-3d';
import type { CameraCommandInput, MapPlace } from '../types';

/** Estado e ações dos botões de câmera (inclinar, norte, localizar, girar). */
export function useMapCameraControls({
  map,
  sendCamera,
  me,
}: {
  map: RefObject<CampusMap3DHandle | null>;
  sendCamera: (c: CameraCommandInput) => void;
  me: MapPlace | null;
}) {
  const [flat, setFlat] = useState(false);
  // rumo da câmera (rad, 0 = norte): o motor avisa depois de cada voo ou gesto
  const [heading, setHeading] = useState(0);

  const toggleTilt = () => {
    setFlat(!flat);
    sendCamera({ type: 'tilt', flat: !flat });
  };
  const rotate = (azimuth: number) => {
    setHeading(azimuth);
    map.current?.setHeading?.(azimuth);
  };
  const north = () => sendCamera({ type: 'north' });
  const locate = () => me && sendCamera({ type: 'focus', p: me.p });
  const onHeading = useCallback((azimuth: number) => setHeading(azimuth), []);

  return { flat, heading, toggleTilt, rotate, north, locate, canLocate: !!me, onHeading };
}

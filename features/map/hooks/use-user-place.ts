import { useTranslation } from 'react-i18next';
import { useMemo } from 'react';

import type { CampusMapUnit, MapPlace, XY } from '../types';
import { makeProjection } from '../utils/geo';
import { useUserLocation } from './use-user-location';

/** Folga (m) além do recorte do mapa em que o aluno ainda conta como "no campus". */
const ON_CAMPUS_MARGIN_M = 150;

/**
 * Posição do aluno em metros do mapa e o lugar "Você" (só quando está no campus, para servir de
 * origem de rota). Arredondada a 2 m e memoizada pelos números: GPS que mexe menos que isso não
 * reenvia nada ao mapa.
 */
export function useUserPlace(bbox: CampusMapUnit['bbox']) {
  const { t } = useTranslation();
  const { location, denied } = useUserLocation();
  const projection = useMemo(() => makeProjection(bbox), [bbox]);

  const [ux, uy] = useMemo(() => {
    if (!location) return [null, null];
    const [x, y] = projection.toLocal(location.lat, location.lon);
    return [Math.round(x / 2) * 2, Math.round(y / 2) * 2];
  }, [location, projection]);
  const userXY = useMemo<XY | null>(() => (ux != null && uy != null ? [ux, uy] : null), [ux, uy]);

  const onCampus =
    !!userXY &&
    Math.abs(userXY[0]) < projection.half[0] + ON_CAMPUS_MARGIN_M &&
    Math.abs(userXY[1]) < projection.half[1] + ON_CAMPUS_MARGIN_M;
  const me = useMemo<MapPlace | null>(
    () => (onCampus && userXY ? { id: 'me', kind: 'me', name: t('map.kind.me'), p: userXY } : null),
    [onCampus, userXY, t]
  );

  return { userXY, me, locationDenied: denied };
}

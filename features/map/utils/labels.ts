// Textos de tela derivados dos dados do mapa (dependem do i18n, não de componentes).

import type { TFunction } from 'i18next';

import { formatDuration } from '@/features/home/hooks/use-home-today';

import type { MapPlace, RouteStep } from '../types';
import { shortStopName } from './places';

export const placeTitle = (p: MapPlace, t: TFunction) =>
  p.kind === 'stop'
    ? shortStopName(p.name)
    : p.kind === 'me'
      ? t('map.kind.me')
      : p.name || t('map.unnamedBuilding');

export const placeKindLabel = (p: MapPlace, t: TFunction) =>
  p.kind === 'stop'
    ? t('map.kind.stop')
    : p.kind === 'me'
      ? t('map.kind.me')
      : p.poi
        ? t(`map.poi.${p.poi.type}`)
        : p.category
          ? t(`map.kind.${p.category}`)
          : t(p.campus === false ? 'map.kind.offCampus' : 'map.kind.building');

/** "agora" ou "em 5 min". */
export const arrivalLabel = (minutes: number, t: TFunction) =>
  minutes === 0 ? t('map.bus.now') : t('map.bus.inTime', { time: formatDuration(minutes) });

const FEMININE_WAY = /^(Rua|Avenida|Av\.|Travessa|Servidão|Rodovia|Alameda|Estrada)/;

/** Instrução de um trecho da rota ("Vire à esquerda na Rua X"). */
export function stepText(s: RouteStep, t: TFunction) {
  if (s.turn === 'stairs') return t('map.steps.stairs');
  const kind = s.turn === 'start' ? 'start' : s.turn;
  if (!s.way) return t(`map.steps.${kind}_path`);
  return t(`map.steps.${kind}_${FEMININE_WAY.test(s.way) ? 'f' : 'm'}`, { way: s.way });
}

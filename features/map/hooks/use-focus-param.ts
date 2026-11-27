import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';

import type { MapPlace } from '../types';
import { placeForClass } from '../utils/next-class';

/**
 * Aberto de fora (ex.: detalhes da matéria) com `?center=CTC&room=INE 101`: seleciona o prédio
 * assim que o mapa fica pronto. `k` muda a cada abertura, para o mesmo destino funcionar de novo.
 */
export function useFocusParam({
  ready,
  places,
  onPick,
}: {
  ready: boolean;
  places: MapPlace[];
  onPick: (place: MapPlace) => void;
}) {
  const { center, room, k } = useLocalSearchParams<{
    center?: string;
    room?: string;
    k?: string;
  }>();
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || !center || handled.current === k) return;
    handled.current = k ?? center;
    const place = placeForClass(places, center, room);
    if (place) onPick(place);
  }, [ready, places, center, room, k, onPick]);
}

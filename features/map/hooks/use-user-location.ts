import * as Location from 'expo-location';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';

export type UserLocation = { lat: number; lon: number; accuracy: number | null };

/**
 * Localização em primeiro plano só enquanto a aba do mapa está visível e o app está aberto
 * (economiza bateria: no Android o pedido de GPS seguiria ativo com o app em segundo plano).
 * Pede permissão na primeira vez que a aba abre; negada, o mapa funciona sem "você está aqui".
 */
let askedThisSession = false;
let pendingRequest: Promise<Location.LocationPermissionResponse> | null = null;
const requestOnce = () => {
  pendingRequest ??= Location.requestForegroundPermissionsAsync().finally(() => {
    askedThisSession = true;
  });
  return pendingRequest;
};

export function useUserLocation() {
  const [location, setLocation] = useState<UserLocation | null>(null);
  const [denied, setDenied] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let sub: Location.LocationSubscription | null = null;
      let cancelled = false;
      // geração do pedido atual: um start antigo que termina depois de um stop não fica ativo
      let gen = 0;
      let running = false;
      // posição repetida (mesmo ponto) não vira estado novo nem re-render
      const update = (c: Location.LocationObjectCoords) =>
        setLocation((prev) =>
          prev && prev.lat === c.latitude && prev.lon === c.longitude
            ? prev
            : { lat: c.latitude, lon: c.longitude, accuracy: c.accuracy }
        );

      const stop = () => {
        gen++;
        running = false;
        sub?.remove();
        sub = null;
      };
      const start = async () => {
        if (running) return;
        running = true;
        const my = ++gen;
        try {
          // Pede uma vez por sessão. No Android o diálogo de permissão leva o app para
          // "background" (stop) e, ao voltar, start rodava de novo: o pedido aparecia
          // duas vezes e gastava as duas chances que o sistema dá.
          const current = await Location.getForegroundPermissionsAsync();
          const { status } =
            current.status === 'granted' || askedThisSession || !current.canAskAgain
              ? current
              : await requestOnce();
          if (cancelled || my !== gen) return;
          if (status !== 'granted') {
            running = false;
            setDenied(true);
            return;
          }
          setDenied(false);
          const last = await Location.getLastKnownPositionAsync();
          if (cancelled || my !== gen) return;
          if (last) update(last.coords);
          const s = await Location.watchPositionAsync(
            { accuracy: Location.Accuracy.Balanced, distanceInterval: 8, timeInterval: 5000 },
            (pos) => update(pos.coords)
          );
          if (cancelled || my !== gen) s.remove();
          else sub = s;
        } catch {
          if (!cancelled && my === gen) {
            running = false;
            setDenied(true);
          }
        }
      };

      if (AppState.currentState !== 'background') start();
      // só "background" para: "inactive" no iOS é passageiro (diálogo de permissão, central de controle)
      const appSub = AppState.addEventListener('change', (state) => {
        if (state === 'active') start();
        else if (state === 'background') stop();
      });
      return () => {
        cancelled = true;
        appSub.remove();
        stop();
      };
    }, [])
  );

  return { location, denied };
}

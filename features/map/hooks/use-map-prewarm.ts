import { MMKV } from 'react-native-mmkv';
import { create } from 'zustand';

const storage = new MMKV({ id: 'map-prewarm' });
const LAST_OPENED_KEY = 'lastOpenedAt';
const PREWARM_WINDOW_MS = 14 * 24 * 60 * 60 * 1000; // 14 dias

function hasRecentMapUse(): boolean {
  const last = storage.getNumber(LAST_OPENED_KEY);
  return typeof last === 'number' && Date.now() - last <= PREWARM_WINDOW_MS;
}

interface MapPrewarmState {
  /** Se o usuário já abriu a aba Mapa nesta sessão (o mapa real já está vivo). */
  openedThisSession: boolean;
  /** Se vale pré-aquecer a WebView em segundo plano (usuário abriu o mapa nos últimos 14 dias). */
  eligible: boolean;
  markOpened: () => void;
}

export const useMapPrewarmStore = create<MapPrewarmState>((set) => ({
  openedThisSession: false,
  eligible: hasRecentMapUse(),
  markOpened: () => {
    storage.set(LAST_OPENED_KEY, Date.now());
    set((s) =>
      s.openedThisSession && s.eligible ? s : { openedThisSession: true, eligible: true }
    );
  },
}));

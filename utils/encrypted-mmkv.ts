import * as SecureStore from 'expo-secure-store';
import { AppState } from 'react-native';
import { MMKV } from 'react-native-mmkv';

const KEY_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
/** MMKV usa AES-128 (chave de até 16 bytes). */
const MMKV_KEY_LENGTH = 16;

const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

/** Esperas entre as tentativas de abrir o store quando o keychain não respondeu. */
const OPEN_RETRY_DELAYS_MS = [250, 1000, 3000];
/** Com o app aberto, depois das primeiras tentativas, continua tentando neste ritmo. */
const OPEN_RETRY_ACTIVE_INTERVAL_MS = 5000;
/**
 * Tempo falhando com o app aberto (aparelho desbloqueado, então não é bloqueio de
 * tela) até desistir da chave e recomeçar com um store vazio.
 */
const ACTIVE_FAILURE_RESET_MS = 20_000;

export interface EncryptedStore {
  getString: (key: string) => string | undefined;
  set: (key: string, value: string) => void;
  delete: (key: string) => void;
  clearAll: () => void;
  /** Falso enquanto o keychain não respondeu: leituras voltam vazias e escritas são descartadas. */
  isOpen: () => boolean;
  /**
   * Avisa quando o store só abriu depois da criação (o keychain não respondeu na
   * primeira leitura). Quem já leu "vazio" precisa ler de novo. Devolve o cancelamento.
   */
  onLateOpen: (listener: () => void) => () => void;
}

function generateKey(): string {
  const bytes = new Uint8Array(MMKV_KEY_LENGTH);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += KEY_CHARS[bytes[i] % KEY_CHARS.length];
  }
  return out;
}

/** Criptografa in-place um store aberto em texto puro e guarda a chave nova. */
function encryptInPlace(store: MMKV, id: string, secureKey: string): MMKV {
  const nextKey = generateKey();
  store.recrypt(nextKey);
  try {
    SecureStore.setItem(secureKey, nextKey, SECURE_STORE_OPTIONS);
  } catch (error) {
    // Sem a chave guardada, o arquivo ficaria ilegível na próxima abertura.
    store.recrypt(undefined);
    console.warn(`[encrypted-mmkv] não guardou a chave de ${id}:`, error);
  }
  return store;
}

/** Lança se o keychain não responder: sem saber a chave, o arquivo não pode ser aberto. */
function openStore(id: string, secureKey: string): MMKV {
  const existingKey = SecureStore.getItem(secureKey, SECURE_STORE_OPTIONS);
  if (existingKey) {
    return new MMKV({ id, encryptionKey: existingKey });
  }
  // Conta antiga (store em texto puro) ou primeira abertura.
  return encryptInPlace(new MMKV({ id }), id, secureKey);
}

/** A chave não volta mais (keystore corrompido): descarta o conteúdo e recomeça. */
function resetStore(id: string, secureKey: string): MMKV {
  const store = new MMKV({ id });
  store.clearAll();
  return encryptInPlace(store, id, secureKey);
}

/**
 * Abre um store MMKV criptografado com chave isolada no SecureStore (Keychain/Keystore).
 * Em contas antigas (store ainda em texto puro), migra in-place com `recrypt` sem perder dados.
 *
 * Se o keychain não responder (aparelho ainda bloqueado depois de reiniciar, erro
 * passageiro), o arquivo não é tocado: abrir um store criptografado sem a chave
 * estragaria os dados. Enquanto isso o store se comporta como vazio e descarta
 * escritas; a abertura é tentada de novo e `onLateOpen` avisa quando der certo.
 */
export function createEncryptedMMKV(id: string): EncryptedStore {
  const secureKey = `mmkv_key_${id.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const listeners = new Set<() => void>();
  let store: MMKV | null = null;
  let pendingClear = false;
  let retryIndex = 0;
  let activeFailingSince: number | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let appStateSubscription: { remove: () => void } | null = null;

  const tryOpen = (): boolean => {
    if (store) return true;
    try {
      store = openStore(id, secureKey);
    } catch (error) {
      console.warn(`[encrypted-mmkv] ${id} indisponível:`, error);
      if (AppState.currentState !== 'active') {
        activeFailingSince = null;
        return false;
      }
      activeFailingSince ??= Date.now();
      if (Date.now() - activeFailingSince < ACTIVE_FAILURE_RESET_MS) return false;
      try {
        store = resetStore(id, secureKey);
      } catch (resetError) {
        console.warn(`[encrypted-mmkv] ${id} não reabriu nem do zero:`, resetError);
        return false;
      }
    }
    if (pendingClear) {
      pendingClear = false;
      store.clearAll();
    }
    return true;
  };

  const finishLateOpen = () => {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    appStateSubscription?.remove();
    appStateSubscription = null;
    for (const listener of [...listeners]) listener();
  };

  const scheduleRetry = () => {
    if (retryTimer) return;
    const active = AppState.currentState === 'active';
    // Em segundo plano para depois das primeiras tentativas; voltar ao app retoma.
    if (retryIndex >= OPEN_RETRY_DELAYS_MS.length && !active) return;
    const delay = OPEN_RETRY_DELAYS_MS[retryIndex] ?? OPEN_RETRY_ACTIVE_INTERVAL_MS;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      retryIndex += 1;
      if (tryOpen()) finishLateOpen();
      else scheduleRetry();
    }, delay);
  };

  if (!tryOpen()) {
    scheduleRetry();
    appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      if (tryOpen()) {
        finishLateOpen();
      } else {
        retryIndex = 0;
        scheduleRetry();
      }
    });
  }

  return {
    getString: (key) => store?.getString(key),
    set: (key, value) => store?.set(key, value),
    delete: (key) => store?.delete(key),
    clearAll: () => {
      if (store) store.clearAll();
      else pendingClear = true;
    },
    isOpen: () => store !== null,
    onLateOpen: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

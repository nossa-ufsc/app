import * as SecureStore from 'expo-secure-store';
import { MMKV } from 'react-native-mmkv';

const KEY_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
/** MMKV usa AES-128 (chave de até 16 bytes). */
const MMKV_KEY_LENGTH = 16;

const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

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

/**
 * Abre um store MMKV criptografado com chave isolada no SecureStore (Keychain/Keystore).
 * Em contas antigas (store ainda em texto puro), migra in-place com `recrypt` sem perder dados.
 */
export function createEncryptedMMKV(id: string): MMKV {
  const secureKey = `mmkv_key_${id.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  try {
    const existingKey = SecureStore.getItem(secureKey, SECURE_STORE_OPTIONS);
    if (existingKey) {
      return new MMKV({ id, encryptionKey: existingKey });
    }
    const store = new MMKV({ id });
    const nextKey = generateKey();
    store.recrypt(nextKey);
    SecureStore.setItem(secureKey, nextKey, SECURE_STORE_OPTIONS);
    return store;
  } catch {
    return new MMKV({ id });
  }
}

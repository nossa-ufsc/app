import { MMKV } from 'react-native-mmkv';

const storage = new MMKV({ id: 'push-installation' });
const KEY = 'installationId';

/**
 * Id aleatório desta instalação do app. Identifica o aparelho no servidor de push sem usar
 * nenhum identificador do sistema; some se o app for desinstalado.
 */
export function getInstallationId(): string {
  const existing = storage.getString(KEY);
  if (existing) return existing;

  const id = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  storage.set(KEY, id);
  return id;
}

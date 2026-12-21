import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const MOODLE_TOKEN_KEY = 'nossa_ufsc_moodle_token';

/**
 * A sincronização em segundo plano roda com o aparelho bloqueado; com a proteção
 * padrão (`WHEN_UNLOCKED`) o token não pode ser lido nessa hora e ela não faz nada.
 */
const TOKEN_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

/**
 * Tokens gravados antes da proteção nova são regravados na primeira leitura que der
 * certo. Só o iOS tem essa proteção.
 */
let migrated = Platform.OS !== 'ios';
/** Muda a cada gravação: a regravação não pode desfazer um logout ou uma reconexão. */
let generation = 0;

/**
 * O token do Moodle dá acesso total à conta do aluno e nunca sai do aparelho.
 * Fica isolado no `SecureStore` (Keychain/Keystore), fora do MMKV.
 */
export const getMoodleToken = async (): Promise<string | null> => {
  try {
    const readGeneration = generation;
    const token = await SecureStore.getItemAsync(MOODLE_TOKEN_KEY, TOKEN_STORE_OPTIONS);
    if (token && !migrated && readGeneration === generation) {
      migrated = true;
      SecureStore.setItemAsync(MOODLE_TOKEN_KEY, token, TOKEN_STORE_OPTIONS).catch(() => {
        migrated = false;
      });
    }
    return token;
  } catch (error) {
    console.error('Error reading Moodle token:', error);
    return null;
  }
};

export const saveMoodleToken = async (token: string | null): Promise<void> => {
  generation += 1;
  try {
    if (token) {
      await SecureStore.setItemAsync(MOODLE_TOKEN_KEY, token, TOKEN_STORE_OPTIONS);
      migrated = true;
    } else {
      await SecureStore.deleteItemAsync(MOODLE_TOKEN_KEY, TOKEN_STORE_OPTIONS);
    }
  } catch (error) {
    console.error('Error saving Moodle token:', error);
  }
};

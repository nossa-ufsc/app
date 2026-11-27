import * as SecureStore from 'expo-secure-store';

const MOODLE_TOKEN_KEY = 'nossa_ufsc_moodle_token';

/**
 * O token do Moodle dá acesso total à conta do aluno e nunca sai do aparelho.
 * Fica isolado no `SecureStore` (Keychain/Keystore), fora do MMKV.
 */
export const getMoodleToken = async (): Promise<string | null> => {
  try {
    return await SecureStore.getItemAsync(MOODLE_TOKEN_KEY);
  } catch (error) {
    console.error('Error reading Moodle token:', error);
    return null;
  }
};

export const saveMoodleToken = async (token: string | null): Promise<void> => {
  try {
    if (token) {
      await SecureStore.setItemAsync(MOODLE_TOKEN_KEY, token);
    } else {
      await SecureStore.deleteItemAsync(MOODLE_TOKEN_KEY);
    }
  } catch (error) {
    console.error('Error saving Moodle token:', error);
  }
};

import { Linking } from 'react-native';

/**
 * Abre um link externo apenas se for `http(s):`; outros esquemas (`javascript:`, `intent:`,
 * esquemas customizados) são ignorados. Retorna se o link foi aberto.
 */
export async function openExternalUrl(url: string | undefined | null): Promise<boolean> {
  const trimmed = url?.trim();
  if (!trimmed || !/^https?:\/\/[^\s/]/i.test(trimmed)) return false;
  try {
    await Linking.openURL(trimmed);
    return true;
  } catch {
    return false;
  }
}

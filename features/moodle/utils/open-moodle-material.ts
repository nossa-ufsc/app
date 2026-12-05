import { Platform, Share } from 'react-native';
import * as IntentLauncher from 'expo-intent-launcher';
import { Directory, File, Paths } from 'expo-file-system';
import { sanitizeFileName } from '@/convex/lib/attachmentRules';
import { openExternalUrl } from '@/utils/open-external-url';
import type { MoodleMaterialItem } from '../api/moodle-client';
import { getMoodleToken } from '../storage/moodle-token';

/** FLAG_GRANT_READ_URI_PERMISSION: permite ao app escolhido ler o arquivo do cache. */
const GRANT_READ = 1;
const MOODLE_HOST = 'presencial.moodle.ufsc.br';

/** Remove qualquer `token` legado da query string (nunca persistir nem enviar ao navegador). */
export function stripMoodleTokenFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.searchParams.has('token')) {
      parsed.searchParams.delete('token');
      return parsed.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

function isMoodlePluginFileUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === MOODLE_HOST &&
      parsed.pathname.includes('pluginfile.php')
    );
  } catch {
    return false;
  }
}

function cacheKeyForUrl(cleanUrl: string): string {
  let hash = 5381;
  for (let i = 0; i < cleanUrl.length; i++) {
    hash = ((hash << 5) + hash) ^ cleanUrl.charCodeAt(i);
  }
  return `m_${(hash >>> 0).toString(36)}`;
}

/**
 * Abre um material do Moodle com segurança:
 * - Arquivos `pluginfile.php`: lê o `wstoken` sob demanda do SecureStore, baixa o arquivo
 *   dentro do app para o cache local e abre localmente — nunca vaza o token na URL do
 *   navegador externo nem no histórico.
 * - Links externos (`url`/`page`): valida esquema `http(s):` via `openExternalUrl`.
 */
export async function openMoodleMaterial(item: MoodleMaterialItem): Promise<boolean> {
  const cleanUrl = stripMoodleTokenFromUrl(item.url);

  if (item.kind !== 'file' || !isMoodlePluginFileUrl(cleanUrl)) {
    return openExternalUrl(cleanUrl);
  }

  const token = await getMoodleToken();
  if (!token) {
    return openExternalUrl(cleanUrl);
  }

  try {
    const authedUrl = new URL(cleanUrl);
    authedUrl.searchParams.set('token', token);

    const dir = new Directory(Paths.cache, 'moodle-materials', cacheKeyForUrl(cleanUrl));
    if (!dir.exists) dir.create({ intermediates: true });

    const fallbackName = cleanUrl.split('?')[0].split('/').pop() || 'material';
    const fileName = sanitizeFileName(item.name || fallbackName) || 'material';
    const target = new File(dir, fileName);

    const local = target.exists
      ? target
      : await File.downloadFileAsync(authedUrl.toString(), target, { idempotent: true });

    if (Platform.OS === 'android') {
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
        data: local.contentUri,
        type: item.mimeType || '*/*',
        flags: GRANT_READ,
      });
    } else {
      await Share.share({ url: local.uri });
    }
    return true;
  } catch {
    return false;
  }
}

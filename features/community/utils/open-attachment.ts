import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as IntentLauncher from 'expo-intent-launcher';
import { Directory, File, Paths } from 'expo-file-system';
import { sanitizeFileName } from '@/convex/lib/attachmentRules';

/** FLAG_GRANT_READ_URI_PERMISSION: deixa o app escolhido ler o arquivo do nosso cache. */
const GRANT_READ = 1;

/**
 * Abre um documento anexado.
 *
 * - iOS: o visualizador do Safari mostra PDF e Office direto da URL.
 * - Android: o Chrome não mostra PDF/Office, só baixa com o nome do storage (sem
 *   extensão). Então baixamos para o cache com o nome certo e pedimos ao sistema um
 *   app que abra aquele tipo (Drive, leitor de PDF, Docs...).
 */
export async function openAttachment(file: { url: string; name: string; contentType: string }) {
  if (Platform.OS !== 'android') {
    await WebBrowser.openBrowserAsync(file.url);
    return;
  }

  // Uma pasta por arquivo do storage (o id está no fim da URL): dois "Resumo.pdf" de
  // posts diferentes não se misturam, e abrir de novo não baixa de novo (banda paga).
  const storageKey = file.url.split('?')[0].split('/').pop() || 'arquivo';
  const dir = new Directory(Paths.cache, 'attachments', storageKey);
  if (!dir.exists) dir.create({ intermediates: true });
  const target = new File(dir, sanitizeFileName(file.name) || 'arquivo');
  const local = target.exists
    ? target
    : await File.downloadFileAsync(file.url, target, { idempotent: true });
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: local.contentUri,
    type: file.contentType,
    flags: GRANT_READ,
  });
}

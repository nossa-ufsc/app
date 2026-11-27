/**
 * URLs que o app abre ou carrega: só `https:` com host. Tudo o que vem de fora (pipelines
 * que raspam sites de terceiros, eventos de alunos) passa por aqui antes de ser gravado,
 * para nenhum `javascript:`, `intent:` ou esquema de outro app chegar ao `Linking`.
 */
export function httpsUrlOrNull(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname ? url.toString() : null;
  } catch {
    return null;
  }
}

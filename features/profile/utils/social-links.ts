export type SocialPlatform = 'instagram' | 'twitter' | 'linkedin' | 'github' | 'lattes';

export interface SocialLinks {
  instagram?: string;
  twitter?: string;
  linkedin?: string;
  github?: string;
  lattes?: string;
}

const PREFIX_MAP: Record<SocialPlatform, string> = {
  instagram: 'https://instagram.com/',
  twitter: 'https://x.com/',
  linkedin: 'https://linkedin.com/in/',
  github: 'https://github.com/',
  lattes: 'https://lattes.cnpq.br/',
};

/** Domínios aceitos em URLs coladas e o formato do handle de cada rede (mesmas regras do backend). */
const RULES: Record<
  SocialPlatform,
  { hosts: string[]; pathPrefix?: string; countrySubdomain?: boolean; handle: RegExp }
> = {
  instagram: { hosts: ['instagram.com'], handle: /^[A-Za-z0-9._-]{1,40}$/ },
  twitter: { hosts: ['x.com', 'twitter.com'], handle: /^[A-Za-z0-9._-]{1,40}$/ },
  // O LinkedIn compartilha links como br.linkedin.com/in/...; o país é descartado.
  linkedin: {
    hosts: ['linkedin.com'],
    pathPrefix: 'in',
    countrySubdomain: true,
    handle: /^[A-Za-z0-9_-]{3,100}$/,
  },
  github: { hosts: ['github.com'], handle: /^[A-Za-z0-9._-]{1,40}$/ },
  lattes: { hosts: ['lattes.cnpq.br'], handle: /^\d{10,20}$/ },
};

const AT_PLATFORMS: SocialPlatform[] = ['instagram', 'twitter', 'github'];

/**
 * Extrai o handle puro do que o usuário digitou (`usuario`, `@usuario` ou uma URL do próprio
 * domínio da rede). Retorna `undefined` se vazio e `null` se não der para normalizar.
 */
export function cleanSocialInput(
  platform: SocialPlatform,
  value: string | undefined
): string | null | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  const rule = RULES[platform];

  let candidate = trimmed;
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('/')) {
    const match = /^(?:https?:\/\/)?(?:www\.|m\.|mobile\.)?([^/?#]+)([^?#]*)/i.exec(trimmed);
    if (!match) return null;
    let host = match[1].toLowerCase();
    if (rule.countrySubdomain) host = host.replace(/^[a-z]{2}\./, '');
    if (!rule.hosts.includes(host)) return null;
    const segments = match[2].split('/').filter(Boolean);
    if (rule.pathPrefix) {
      if (segments.shift()?.toLowerCase() !== rule.pathPrefix) return null;
    }
    if (segments.length !== 1) return null;
    candidate = segments[0];
  }

  const handle = candidate.replace(/^@+/, '');
  return rule.handle.test(handle) ? handle : null;
}

/**
 * Monta a URL `https://` da rede sempre a partir do prefixo fixo + handle normalizado.
 * Valores antigos salvos como URL passam pelo mesmo normalizador; inválidos viram `null`.
 */
export function buildSocialUrl(platform: SocialPlatform, rawValue: string): string | null {
  const handle = cleanSocialInput(platform, rawValue);
  if (!handle) return null;
  return `${PREFIX_MAP[platform]}${encodeURIComponent(handle)}`;
}

/**
 * Formata um rótulo curto legível para exibir no chip da rede social.
 */
export function formatSocialHandle(platform: SocialPlatform, rawValue: string): string {
  const handle = cleanSocialInput(platform, rawValue);
  if (!handle) return '';
  return AT_PLATFORMS.includes(platform) ? `@${handle}` : handle;
}

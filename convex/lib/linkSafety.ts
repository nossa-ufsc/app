import { linkHost } from './links';

/**
 * Checagem dos links de posts e comentários antes de publicar, em camadas:
 *
 * 1. Regras locais (grátis, sem rede): endereços que só servem para enganar, como IP
 *    puro, `usuario@` antes do domínio, domínio com letras de outro alfabeto, imitação
 *    de domínio da UFSC (o golpe mais comum aqui é a página falsa do idUFSC) e link
 *    direto para executável.
 * 2. Encurtadores (bit.ly...) são recusados: escondem o destino, e o destino pode mudar
 *    depois da checagem. Pedimos o link completo.
 * 3. Google Safe Browsing, se `SAFE_BROWSING_API_KEY` estiver configurada: lista de
 *    phishing e malware conhecidos.
 * 4. A prévia do post segue os redirecionamentos do primeiro link e passa cada salto
 *    pelas mesmas regras (um link "limpo" que redireciona para um .exe é barrado).
 *
 * O que a página diz (título e descrição da prévia) vai junto do texto para a moderação
 * por IA, que pega site adulto, golpe e propaganda.
 */

export type LinkVerdict = 'unsafe_link' | 'shortened_link' | null;

export type LinkPreview = {
  url: string;
  domain: string;
  title: string;
  description?: string;
  siteName?: string;
};

const SHORTENERS = new Set([
  'bit.ly',
  'bitly.com',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'is.gd',
  'v.gd',
  'cutt.ly',
  'ow.ly',
  'rebrand.ly',
  'rb.gy',
  'shorturl.at',
  'tiny.cc',
  's.id',
  'encurtador.com.br',
  'encurta.net',
  'abre.ai',
  'l1nk.dev',
  'short.io',
  'shorte.st',
  'adf.ly',
  'linktr.ee',
]);

/** Extensões que instalam ou executam algo. */
const DANGEROUS_EXTENSIONS =
  /\.(exe|msi|bat|cmd|scr|ps1|vbs|vbe|jse|wsf|jar|apk|xapk|dmg|pkg|iso|img|hta|lnk|reg|cpl)$/i;

/** Serviços de DNS curinga que apontam qualquer nome para um IP (127.0.0.1.nip.io...). */
const WILDCARD_IP_DOMAINS = [
  'nip.io',
  'sslip.io',
  'xip.io',
  'traefik.me',
  'localtest.me',
  'lvh.me',
  'vcap.me',
  'lacolhost.com',
];

/** IPv4 embutido no nome (10.0.0.1.algo.com, 192-168-0-1.algo.com). */
const EMBEDDED_IPV4 = /(^|[.-])\d{1,3}([.-])\d{1,3}\2\d{1,3}\2\d{1,3}([.-]|$)/;

const isUnder = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/**
 * Decodifica sem lançar: com `%` solto ou Latin-1 (50%-off, caf%E9), vai byte a byte,
 * para `.ex%65` não escapar da regra de extensão.
 */
function safeDecode(path: string) {
  try {
    return decodeURIComponent(path);
  } catch {
    return path.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  }
}

const isUfscHost = (host: string) => host === 'ufsc.br' || host.endsWith('.ufsc.br');

/** Nomes que, fora de `ufsc.br`, só aparecem em imitação (ufsc.br.login-seguro.com, idufsc-acesso.net). */
const UFSC_BAIT = /ufsc[.-]?br|idufsc|cagr|moodle-?ufsc|sigaa-?ufsc/;

export function staticLinkCheck(href: string): LinkVerdict {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return 'unsafe_link';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'unsafe_link';
  // https://ufsc.br@golpe.com abre golpe.com.
  if (url.username || url.password) return 'unsafe_link';
  if (url.port && url.port !== '80' && url.port !== '443') return 'unsafe_link';

  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (/^\d+(\.\d+){3}$/.test(host) || host.startsWith('[')) return 'unsafe_link';
  if (!host.includes('.') || isUnder(host, 'localhost') || host.endsWith('.local'))
    return 'unsafe_link';
  if (WILDCARD_IP_DOMAINS.some((domain) => isUnder(host, domain))) return 'unsafe_link';
  if (EMBEDDED_IPV4.test(host)) return 'unsafe_link';
  // Punycode (xn--) é como letras de outro alfabeto chegam: "ufsс.br" com c cirílico.
  if (host.split('.').some((label) => label.startsWith('xn--'))) return 'unsafe_link';
  if (!isUfscHost(host) && UFSC_BAIT.test(host)) return 'unsafe_link';
  if (
    DANGEROUS_EXTENSIONS.test(url.pathname) ||
    DANGEROUS_EXTENSIONS.test(safeDecode(url.pathname))
  )
    return 'unsafe_link';

  if (SHORTENERS.has(host.replace(/^www\./, ''))) return 'shortened_link';
  return null;
}

/** `true` se o Google conhece algum dos endereços como phishing ou malware. */
async function inSafeBrowsing(urls: string[]) {
  const key = process.env.SAFE_BROWSING_API_KEY;
  if (!key || urls.length === 0) return false;
  try {
    const res = await fetch(
      `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${key}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client: { clientId: 'nossa-ufsc', clientVersion: '1.0' },
          threatInfo: {
            threatTypes: [
              'MALWARE',
              'SOCIAL_ENGINEERING',
              'UNWANTED_SOFTWARE',
              'POTENTIALLY_HARMFUL_APPLICATION',
            ],
            platformTypes: ['ANY_PLATFORM'],
            threatEntryTypes: ['URL'],
            threatEntries: urls.map((url) => ({ url })),
          },
        }),
      }
    );
    if (!res.ok) throw new Error(`Safe Browsing respondeu ${res.status}`);
    const data = (await res.json()) as { matches?: unknown[] };
    return (data.matches?.length ?? 0) > 0;
  } catch (error) {
    // Fora do ar não trava a publicação: as regras locais e a IA continuam valendo.
    console.error('Falha no Safe Browsing', error);
    return false;
  }
}

// ------------------------------------------------------------------ prévia

const PREVIEW_TIMEOUT_MS = 4000;
const MAX_REDIRECTS = 4;
/** As meta tags ficam no `<head>`; não precisamos da página inteira. */
const MAX_HTML_BYTES = 256 * 1024;
const USER_AGENT = 'Mozilla/5.0 (compatible; NossaUFSC-LinkPreview/1.0)';

async function fetchWithTimeout(url: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PREVIEW_TIMEOUT_MS);
  try {
    return await fetch(url, {
      redirect: 'manual',
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function readHead(res: Response) {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < MAX_HTML_BYTES) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    size += value.length;
  }
  await reader.cancel().catch(() => {});
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk.subarray(0, Math.min(chunk.length, size - offset)), offset);
    offset += chunk.length;
  }
  const charset = /charset=([\w-]+)/i.exec(res.headers.get('content-type') ?? '')?.[1];
  try {
    return new TextDecoder(charset ?? 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function safeCodePoint(cp: number, fallback: string) {
  if (!Number.isInteger(cp) || cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
    return fallback;
  }
  return String.fromCodePoint(cp);
}

function cleanText(raw: string | undefined, max: number) {
  if (!raw) return undefined;
  const text = raw
    .replace(/&#x([0-9a-f]+);/gi, (match, hex) => safeCodePoint(parseInt(hex, 16), match))
    .replace(/&#(\d+);/g, (match, dec) => safeCodePoint(Number(dec), match))
    .replace(/&(\w+);/g, (match, name) => ENTITIES[name.toLowerCase()] ?? match)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return undefined;
  return text.length > max ? `${text.slice(0, max - 1).trim()}…` : text;
}

function metaContent(html: string, names: string[]) {
  for (const name of names) {
    const tag = new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*>`, 'i').exec(
      html
    )?.[0];
    const match = tag && /content=(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const content = match ? (match[1] ?? match[2]) : undefined;
    if (content) return content;
  }
  return undefined;
}

function parsePreview(html: string, url: string): LinkPreview | null {
  const title = cleanText(
    metaContent(html, ['og:title', 'twitter:title']) ??
      /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1],
    160
  );
  if (!title) return null;
  return {
    url,
    domain: linkHost(url),
    title,
    description: cleanText(
      metaContent(html, ['og:description', 'twitter:description', 'description']),
      240
    ),
    siteName: cleanText(metaContent(html, ['og:site_name']), 60),
  };
}

/**
 * Segue os redirecionamentos (cada salto passa pelas regras) e lê título e descrição.
 * Falha de rede só tira a prévia; o que derruba a publicação é salto suspeito.
 */
async function fetchPreview(
  href: string,
  { readHtml = true }: { readHtml?: boolean } = {}
): Promise<{ verdict: LinkVerdict; preview: LinkPreview | null; finalUrl: string }> {
  let current = href;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await fetchWithTimeout(current);
      const location = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && location) {
        await res.body?.cancel().catch(() => {});
        // Fora do `catch` de rede: erro aqui recusa o link (fail closed), não vira "sem prévia".
        let verdict: LinkVerdict;
        try {
          current = new URL(location, current).toString();
          verdict = staticLinkCheck(current);
        } catch {
          verdict = 'unsafe_link';
        }
        if (verdict) return { verdict: 'unsafe_link', preview: null, finalUrl: current };
        continue;
      }
      if (!readHtml) {
        await res.body?.cancel().catch(() => {});
        return { verdict: null, preview: null, finalUrl: current };
      }
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || !/text\/html|application\/xhtml/i.test(type)) {
        await res.body?.cancel().catch(() => {});
        return { verdict: null, preview: null, finalUrl: current };
      }
      return {
        verdict: null,
        preview: parsePreview(await readHead(res), current),
        finalUrl: current,
      };
    }
  } catch (error) {
    console.warn('Prévia de link indisponível', current, error);
  }
  return { verdict: null, preview: null, finalUrl: current };
}

const MAX_REDIRECT_CHECKS = 5;

/**
 * Checa todos os links (incluindo saltos de redirecionamento) e, se `withPreview`, monta
 * a prévia do primeiro. O primeiro link barrado decide o veredito.
 */
export async function inspectLinks(
  urls: string[],
  { withPreview = false }: { withPreview?: boolean } = {}
): Promise<{ verdict: LinkVerdict; preview: LinkPreview | null }> {
  if (urls.length === 0) return { verdict: null, preview: null };

  for (const url of urls) {
    const verdict = staticLinkCheck(url);
    if (verdict) return { verdict, preview: null };
  }

  const fetchedAll = await Promise.all(
    urls
      .slice(0, MAX_REDIRECT_CHECKS)
      .map((url, idx) => fetchPreview(url, { readHtml: withPreview && idx === 0 }))
  );
  const blocked = fetchedAll.find((result) => result.verdict);
  if (blocked?.verdict) return { verdict: blocked.verdict, preview: null };

  const toCheck = [...new Set([...urls, ...fetchedAll.map((r) => r.finalUrl)])];
  if (await inSafeBrowsing(toCheck)) return { verdict: 'unsafe_link', preview: null };

  return { verdict: null, preview: fetchedAll[0]?.preview ?? null };
}

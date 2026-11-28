/**
 * Links em posts e comentários, compartilhado entre o servidor e o app. Um extrator só
 * decide o que é link: o servidor checa exatamente o que o app vai deixar clicável. Não
 * existe link com texto escondido ([texto](url)): o que aparece é o endereço de verdade.
 *
 * Sem `URL` aqui: o `URL` do React Native não implementa `hostname`. O servidor usa
 * `URL` à vontade em `linkSafety.ts`.
 */

export const LINK_LIMITS = {
  perPost: 5,
  perComment: 3,
} as const;

/**
 * Domínios sem `https://` nem `www.` só viram link com estes finais, para não pegar
 * "arquivo.pdf" ou "node.js". Fora disso, é preciso escrever o endereço completo.
 */
const BARE_TLDS = 'com|br|org|net|edu|gov|io|dev|app|me';

const LINK_RE = new RegExp(
  String.raw`(?:https?:\/\/|www\.)[^\s<>"'\`]+` +
    // Só começa na borda de uma sequência de rótulos: sem isso, "a.a.a.a...1" é tentado
    // a partir de cada ponto (quadrático). No meio de palavra já não valia como link.
    String.raw`|(?<![a-z0-9.-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:${BARE_TLDS})(?![a-z0-9-])(?:[\/?#][^\s<>"'\`]*)?`,
  'gi'
);

/** Pontuação colada no fim ("veja ufsc.br."), mas parênteses equilibrados ficam (Wikipedia). */
function trimTrailing(raw: string) {
  let text = raw;
  for (;;) {
    const last = text[text.length - 1];
    if (!last) return text;
    if ('.,;:!?\'"*'.includes(last)) {
      text = text.slice(0, -1);
    } else if (last === ')' || last === ']' || last === '}') {
      const open = last === ')' ? '(' : last === ']' ? '[' : '{';
      if (text.split(open).length >= text.split(last).length) return text;
      text = text.slice(0, -1);
    } else {
      return text;
    }
  }
}

export type TextSegment =
  { type: 'text'; text: string } | { type: 'link'; text: string; href: string };

/** Divide o texto em trechos comuns e links (com `href` sempre `http(s)://`). */
export function splitLinks(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(LINK_RE)) {
    const start = match.index ?? 0;
    // E-mail (fulano@ufsc.br) ou pedaço de palavra: não é link.
    const before = text[start - 1];
    if (before && /[@\w./-]/.test(before)) continue;
    const raw = trimTrailing(match[0]);
    if (!raw.includes('.')) continue;

    if (start > cursor) segments.push({ type: 'text', text: text.slice(cursor, start) });
    const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    segments.push({ type: 'link', text: raw, href });
    cursor = start + raw.length;
  }
  if (cursor < text.length) segments.push({ type: 'text', text: text.slice(cursor) });
  return segments;
}

export const extractLinks = (text: string) =>
  splitLinks(text).flatMap((s) => (s.type === 'link' ? [s.href] : []));

/** Domínio para mostrar ("www.youtube.com" → "youtube.com"). */
export function linkHost(href: string) {
  const authority = href.replace(/^https?:\/\//i, '').split(/[/?#]/)[0] ?? '';
  const host = authority.split('@').pop()!.replace(/:\d+$/, '').toLowerCase();
  return host.replace(/^www\./, '');
}

/** Texto curto para mostrar: sem `https://`, cortado no fim (o domínio fica sempre inteiro). */
export function displayLink(text: string, max = 48) {
  const clean = text.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  if (clean.length <= max) return clean;
  const host = clean.split(/[/?#]/)[0];
  return `${clean.slice(0, Math.max(max, host.length + 2) - 1)}…`;
}

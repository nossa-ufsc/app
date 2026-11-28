/**
 * Markdown do fórum: a árvore permitida, a escrita canônica e as regras de link.
 * Compartilhado entre o servidor e o app; a leitura (md4c) fica em `markdownParse.ts`,
 * só no servidor.
 *
 * O servidor nunca grava o markdown que chegou: lê com o md4c (o mesmo parser que
 * renderiza no app), fica só com o subconjunto permitido e escreve de novo numa forma
 * canônica, com a pontuação do texto escapada. Depois relê o canônico com o md4c e só
 * grava se a releitura for exatamente a árvore aprovada. Assim o app só encontra
 * construções que este código gerou e checou: nada de HTML, imagem externa,
 * `javascript:` ou link que a checagem não viu.
 *
 * Permitido em `post`: parágrafos, títulos (até `###`), listas (até 3 níveis), negrito,
 * itálico, tachado, spoiler (`||texto||`) e links. `inline` (para comentários, mais
 * tarde) fica só com a formatação de texto e os links, sem títulos nem listas.
 *
 * Links com texto (`[texto](url)`) são aceitos, mas:
 * - só `http(s)`, sem usuário/senha, sem espaço, controle ou caractere invisível;
 * - se o texto parece um endereço de outro domínio (inclusive com letras de outro
 *   alfabeto), o texto fica como texto comum e o endereço real aparece logo depois;
 * - todo destino entra na contagem e na checagem de links, igual aos endereços soltos.
 *
 * Sem `URL` aqui, pelo mesmo motivo de `links.ts` (o `URL` do React Native é parcial).
 */
import { displayLink, linkHost, splitLinks } from './links';

export type MarkdownMode = 'post' | 'inline';

export const MARKDOWN_LIMITS = {
  /** Teto do markdown que chega, antes de ler. */
  sourceMax: 10000,
  headingMaxLevel: 3,
  listDepthMax: 3,
  hrefMax: 2048,
  orderedStartMax: 9999,
} as const;

// ------------------------------------------------------------------ árvore

export type InlineNode =
  | { type: 'text'; text: string }
  | { type: 'break' }
  | { type: 'strong' | 'em' | 'del' | 'spoiler'; children: InlineNode[] }
  | { type: 'link'; href: string; children: InlineNode[] };

export type ListItem = { content: InlineNode[]; sublists: ListBlock[] };
export type ListBlock = { type: 'list'; ordered: boolean; start: number; items: ListItem[] };
export type BlockNode =
  | { type: 'paragraph'; children: InlineNode[] }
  | { type: 'heading'; level: number; children: InlineNode[] }
  | ListBlock;

export type MarkdownDoc = BlockNode[];

export const text = (value: string): InlineNode => ({ type: 'text', text: value });

// ------------------------------------------------------------------ texto e links

/**
 * Invisíveis e marcas de direção: escondem letras ("ufsc.b\u200br"), invertem o texto
 * ("gnp.exe") ou separam palavras da moderação. Saem do texto inteiro.
 */
export const INVISIBLE =
  /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u034f\u0600-\u0605\u061c\u06dd\u070f\u0890\u0891\u08e2\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff9-\ufffb\u{110bd}\u{110cd}\u{13430}-\u{1343f}\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]/gu;

/** Espaços estreitos: "cagr. ufsc. br" com espaço de 1px parece um domínio. */
const THIN_SPACES = /[\u2000-\u200a\u202f\u205f\u3000]/g;

/** Pontos de outros alfabetos e símbolos que parecem ".". */
const DOT_LOOKALIKES =
  /[\u00b7\u0589\u06d4\u0701\u0702\u16eb\u2024\u2027\u2219\u22c5\u2e31\u2e3c\u3002\u30fb\ua4f8\ufe52\uff0e\uff61\uff65]/g;

/** Endereço seguro para gravar, ou null. Aceita domínio sem esquema ("ufsc.br"). */
export function safeHref(raw: string): string | null {
  const value = raw.trim();
  if (!value || value.length > MARKDOWN_LIMITS.hrefMax) return null;
  // Controle, qualquer espaço (inclusive Unicode), invisíveis e o que quebraria o
  // destino canônico `<...>`.
  INVISIBLE.lastIndex = 0;
  if (/[\u0000-\u0020\u007f-\u00a0<>"\\`]|\s/u.test(value) || INVISIBLE.test(value)) return null;
  let href: string;
  if (/^https?:\/\//i.test(value)) {
    href = value.replace(/^http(s?):\/\//i, (_, s: string) => `http${s.toLowerCase()}://`);
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    return null; // javascript:, data:, mailto:, intent:...
  } else {
    // Sem esquema: só vale se o extrator de links concordar que é um endereço.
    const segments = splitLinks(value);
    if (segments.length !== 1 || segments[0].type !== 'link') return null;
    href = segments[0].href;
  }
  const authority = href.replace(/^https?:\/\//i, '').split(/[/?#]/)[0] ?? '';
  // "https://ufsc.br@golpe.com" engana quem lê: sem credenciais no endereço.
  if (!authority || authority.includes('@')) return null;
  const host = linkHost(href);
  if (!host.includes('.') || host.startsWith('.') || host.endsWith('.')) return null;
  return href;
}

/**
 * Extensões de arquivo que não são domínio de topo: "edital.pdf" e "Node.js" não
 * fingem ser site. (`.zip`, `.mov` e `.md` são domínios de verdade e ficam de fora.)
 */
const FILE_EXTENSIONS = new Set(
  'pdf doc docx odt ppt pptx odp xls xlsx ods csv txt rtf png jpg jpeg gif webp heic svg mp3 mp4 rar 7z js ts py ipynb'.split(
    ' '
  )
);

/**
 * Hospedagens onde qualquer pessoa publica num subdomínio: "google.com" apontando para
 * sites.google.com/golpe não é o Google falando.
 */
const USER_CONTENT_ZONES = [
  'sites.google.com',
  'github.io',
  'vercel.app',
  'netlify.app',
  'pages.dev',
  'workers.dev',
  'blogspot.com',
  'wordpress.com',
  'firebaseapp.com',
  'web.app',
  'herokuapp.com',
  'glitch.me',
  'notion.site',
  'wixsite.com',
  'carrd.co',
  'canva.site',
  'framer.website',
  'webflow.io',
  'onrender.com',
  'replit.app',
];

const isUnder = (host: string, zone: string) => host === zone || host.endsWith(`.${zone}`);

/** Último rótulo parece domínio de topo? ASCII ou outro alfabeto; "introdução" não. */
const looksLikeTld = (tld: string) =>
  /^[a-z][a-z0-9-]+$/.test(tld) ||
  (/^\p{L}[\p{L}\p{N}-]+$/u.test(tld) && !/[\u00c0-\u024f]/.test(tld) && !/[a-z]/.test(tld));

/**
 * O texto de um link mostra um endereço diferente do destino? Normaliza (NFKC, sem
 * invisíveis nem espaços estreitos, pontos parecidos viram ".") e olha cada palavra:
 * "algo.algo" com final de domínio, em qualquer alfabeto, é um endereço. Letras parecidas
 * de outro alfabeto ("ufsс.br" com c cirílico) contam como outro domínio. Linear: só
 * `split` e regex ancoradas.
 */
export function labelMisleads(label: string, href: string) {
  const normalized = label
    .replace(INVISIBLE, '')
    .replace(THIN_SPACES, '')
    .normalize('NFKC')
    .replace(INVISIBLE, '')
    .replace(DOT_LOOKALIKES, '.')
    .toLowerCase()
    .trim();
  // O texto é o próprio endereço do destino: nada escondido.
  const bare = href.replace(/^https?:\/\//i, '').toLowerCase();
  if ([href.toLowerCase(), bare, displayLink(href).toLowerCase()].includes(normalized)) {
    return false;
  }
  const host = linkHost(href).toLowerCase();
  const userContent = USER_CONTENT_ZONES.some((zone) => isUnder(host, zone));

  for (const word of normalized.split(/[\s,;!?()[\]{}<>"'«»“”‘’|*_~`^]+/)) {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//.test(word);
    // Pontuação no começo ("//", "-", ".", "@") não esconde o domínio.
    const token = word.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/^[^\p{L}\p{N}]+/u, '');
    const shown = (token.split(/[/?#\\]/)[0] ?? '')
      .split('@')
      .pop()!
      .replace(/:\d*$/, '')
      .replace(/\.+$/, '')
      .replace(/^www\./, '');
    const labels = shown.split('.');
    if (labels.length < 2 || labels.some((part) => !part)) continue;
    const tld = labels[labels.length - 1];
    if (!looksLikeTld(tld)) continue;
    // Nome de arquivo ("edital.pdf"), a menos que venha com esquema ("https://x.pdf").
    if (!withScheme && labels.length === 2 && FILE_EXTENSIONS.has(tld)) continue;
    if (shown === host) continue;
    // "ufsc.br" para prograd.ufsc.br, ou "prograd.ufsc.br" para ufsc.br: mesmo dono,
    // fora das hospedagens de conteúdo de usuário.
    if (!userContent && (isUnder(host, shown) || isUnder(shown, host))) continue;
    return true;
  }
  return false;
}

/** Troca quebras de linha por espaço em toda a subárvore. */
export function withoutBreaks(nodes: InlineNode[]): InlineNode[] {
  return nodes.map((node) => {
    if (node.type === 'break') return text(' ');
    if (node.type === 'text') return node;
    return { ...node, children: withoutBreaks(node.children) };
  });
}

/**
 * Link com texto. Se o texto mostra o endereço de outro domínio, não vira link: o texto
 * fica como está e o destino real aparece em seguida.
 */
export function buildLink(href: string, rawChildren: InlineNode[]): InlineNode[] {
  // Texto de link é uma linha só: quebra dentro dele desmontaria o `[...](...)`.
  const children = withoutBreaks(rawChildren);
  const label = plainInline(children, { spoilers: 'show' }).trim();
  const real: InlineNode = { type: 'link', href, children: [text(displayLink(href))] };
  if (!label) return [real];
  if (labelMisleads(label, href)) {
    // Cada endereço visível leva aonde diz; o destino real aparece em seguida.
    return [...linkify(children), text(' ('), real, text(')')];
  }
  return [{ type: 'link', href, children }];
}

/** Endereços no texto viram link, também dentro de formatação. */
function linkify(nodes: InlineNode[]): InlineNode[] {
  return nodes.flatMap((node): InlineNode[] => {
    if (node.type === 'text') return textWithLinks(node.text, false);
    if (node.type === 'break' || node.type === 'link') return [node];
    return [{ ...node, children: linkify(node.children) }];
  });
}

/** Texto solto: endereços viram link (mesmo extrator e validação do resto do app). */
export function textWithLinks(value: string, inLink: boolean): InlineNode[] {
  if (!value) return [];
  const out: InlineNode[] = [];
  value.split('\n').forEach((line, index) => {
    if (index > 0) out.push({ type: 'break' });
    if (inLink) {
      out.push(text(line));
      return;
    }
    for (const segment of splitLinks(line)) {
      const href = segment.type === 'link' ? safeHref(segment.href) : null;
      out.push(href ? { type: 'link', href, children: [text(segment.text)] } : text(segment.text));
    }
  });
  return out;
}

// ------------------------------------------------------------------ limpeza da árvore

/** Junta textos vizinhos, tira formatação vazia e espaços que quebrariam `**`. */
export function normalizeInline(nodes: InlineNode[]): InlineNode[] {
  const out: InlineNode[] = [];
  const push = (node: InlineNode) => {
    const last = out[out.length - 1];
    if (node.type === 'text') {
      if (!node.text) return;
      if (last?.type === 'text') last.text += node.text;
      else out.push({ ...node });
      return;
    }
    if (node.type === 'break') {
      // Linha só com `\` não é quebra no CommonMark: quebras seguidas viram uma.
      if (last?.type !== 'break') out.push(node);
      return;
    }
    const children = normalizeInline(node.children);
    if (children.length === 0) return;
    if (node.type === 'link') {
      out.push({ ...node, children });
      return;
    }
    // Delimitador colado em espaço não abre/fecha: o espaço sai para fora.
    const head = children[0];
    const tail = children[children.length - 1];
    const lead = head.type === 'text' ? (/^\s+/.exec(head.text)?.[0] ?? '') : '';
    const trail = tail.type === 'text' ? (/\s+$/.exec(tail.text)?.[0] ?? '') : '';
    if (lead && head.type === 'text') head.text = head.text.slice(lead.length);
    if (trail && tail.type === 'text') tail.text = tail.text.slice(0, -trail.length);
    // Só o texto das pontas mudou: tira o que ficou vazio, sem normalizar de novo
    // (normalizar duas vezes por nível seria exponencial na profundidade).
    const inner = children.filter((n) => n.type !== 'text' || n.text.length > 0);
    if (lead) push(text(lead));
    if (inner.length > 0 && !inner.every((n) => n.type === 'break')) {
      // Mesma formatação encostada ("**a****b**"): vira uma só.
      if (last && last.type === node.type && !lead) {
        (last as { children: InlineNode[] }).children.push(...inner);
      } else {
        out.push({ ...node, children: inner });
      }
    }
    if (trail) push(text(trail));
  };
  nodes.forEach(push);
  // Espaço colado numa quebra de linha some na releitura (e mexeria no recuo da lista).
  out.forEach((node, i) => {
    if (node.type !== 'text') return;
    if (out[i - 1]?.type === 'break') node.text = node.text.replace(/^\s+/, '');
    if (out[i + 1]?.type === 'break') node.text = node.text.replace(/\s+$/, '');
  });
  // Sem quebra ou espaço sobrando nas pontas.
  while (out[0]?.type === 'break') out.shift();
  while (out[out.length - 1]?.type === 'break') out.pop();
  const first = out[0];
  if (first?.type === 'text') first.text = first.text.replace(/^\s+/, '');
  const lastNode = out[out.length - 1];
  if (lastNode?.type === 'text') lastNode.text = lastNode.text.replace(/\s+$/, '');
  return out.filter((n) => n.type !== 'text' || n.text.length > 0);
}

export function normalizeBlocks(blocks: BlockNode[]): BlockNode[] {
  const out: BlockNode[] = [];
  for (const block of blocks) {
    if (block.type === 'list') {
      const items = block.items
        .map((item) => ({
          content: normalizeInline(item.content),
          sublists: normalizeBlocks(item.sublists) as ListBlock[],
        }))
        .filter((item) => item.content.length > 0 || item.sublists.length > 0);
      const previous = out[out.length - 1];
      // Duas listas do mesmo tipo seguidas (o que as separava foi descartado) o md4c lê
      // como uma só: junta aqui para a releitura bater.
      if (previous?.type === 'list' && previous.ordered === block.ordered) {
        previous.items.push(...items);
      } else if (items.length > 0) out.push({ ...block, items });
    } else {
      // Título é uma linha só, inclusive dentro de links e formatação.
      const children = normalizeInline(
        block.type === 'heading' ? withoutBreaks(block.children) : block.children
      );
      if (children.length > 0) out.push({ ...block, children });
    }
  }
  return out;
}

/**
 * Tira a formatação (último recurso quando a releitura não bate). `keepSpoilers`: o que
 * a pessoa quis esconder continua escondido; sem ele, o spoiler vira o marcador e o
 * conteúdo sai do post, mas nunca fica à mostra.
 */
export function stripFormatting(doc: MarkdownDoc, keepSpoilers: boolean): MarkdownDoc {
  const strip = (nodes: InlineNode[]): InlineNode[] =>
    normalizeInline(
      nodes.flatMap((node): InlineNode[] => {
        if (node.type === 'text' || node.type === 'break') return [node];
        if (node.type === 'link' || (keepSpoilers && node.type === 'spoiler')) {
          return [{ ...node, children: strip(node.children) }];
        }
        if (node.type === 'spoiler') return [text(SPOILER_PLACEHOLDER)];
        return strip(node.children);
      })
    );
  const block = (b: BlockNode): BlockNode =>
    b.type === 'list'
      ? {
          ...b,
          items: b.items.map((item) => ({
            content: strip(item.content),
            sublists: item.sublists.map((sub) => block(sub) as ListBlock),
          })),
        }
      : { ...b, children: strip(b.children) };
  return normalizeBlocks(doc.map(block));
}

// ------------------------------------------------------------------ escrita canônica

/**
 * Escapa toda pontuação que abre alguma construção (ênfase, link, HTML, entidade,
 * título, lista, autolink de `www.`, `://` e e-mail): o md4c não acha nada que não seja
 * nosso. Vírgula, ponto e vírgula, interrogação, aspas e `%` não fazem nada e ficam.
 */
export const escapeMarkdownText = (value: string) =>
  value.replace(/[!#$&()*+\-./:<=>@[\\\]^_`{|}~]/g, (char) => `\\${char}`).replace(/ {2,}/g, ' ');

function serializeInline(nodes: InlineNode[], indent: string): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'text':
          return escapeMarkdownText(node.text);
        case 'break':
          return `\\\n${indent}`;
        case 'strong':
          return `**${serializeInline(node.children, indent)}**`;
        case 'em':
          return `*${serializeInline(node.children, indent)}*`;
        case 'del':
          return `~~${serializeInline(node.children, indent)}~~`;
        case 'spoiler':
          return `||${serializeInline(node.children, indent)}||`;
        case 'link':
          // `&` escapado: o md4c decodifica entidades (`&#58;`) no destino, e o endereço
          // aberto tem que ser exatamente o que o servidor checou.
          return `[${serializeInline(node.children, indent)}](<${node.href.replace(/&/g, '\\&')}>)`;
      }
    })
    .join('');
}

function serializeList(list: ListBlock, indent: string): string {
  return list.items
    .map((item, index) => {
      const marker = list.ordered ? `${list.start + index}. ` : '- ';
      const inner = indent + ' '.repeat(marker.length);
      const line = `${indent}${marker}${serializeInline(item.content, inner)}`;
      const subs = item.sublists.map((sub) => serializeList(sub, inner));
      return [line, ...subs].join('\n');
    })
    .join('\n');
}

/** Markdown canônico da árvore (é o que fica gravado no post). */
export function serializeMarkdown(doc: MarkdownDoc): string {
  return doc
    .map((block) => {
      switch (block.type) {
        case 'paragraph':
          return serializeInline(block.children, '');
        case 'heading':
          return `${'#'.repeat(block.level)} ${serializeInline(withoutBreaks(block.children), '')}`;
        case 'list':
          return serializeList(block, '');
      }
    })
    .join('\n\n');
}

// ------------------------------------------------------------------ texto puro e links

type PlainOptions = {
  /** `hide`: o conteúdo do spoiler não vaza na lista nem em notificação. */
  spoilers: 'show' | 'hide';
  /** Moderação vê o destino de cada link, não só o texto dele. */
  hrefs?: boolean;
};

export const SPOILER_PLACEHOLDER = '░░░░░';

function plainInline(nodes: InlineNode[], opts: PlainOptions): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'text':
          return node.text;
        case 'break':
          return '\n';
        case 'spoiler':
          return opts.spoilers === 'hide' ? SPOILER_PLACEHOLDER : plainInline(node.children, opts);
        case 'link': {
          const label = plainInline(node.children, opts);
          return opts.hrefs && label !== node.href ? `${label} (${node.href})` : label;
        }
        default:
          return plainInline(node.children, opts);
      }
    })
    .join('');
}

function plainList(list: ListBlock, opts: PlainOptions, indent: string): string {
  return list.items
    .map((item, index) => {
      const marker = list.ordered ? `${list.start + index}.` : '•';
      const line = `${indent}${marker} ${plainInline(item.content, opts)}`;
      return [line, ...item.sublists.map((sub) => plainList(sub, opts, `${indent}  `))].join('\n');
    })
    .join('\n');
}

/** Texto sem marcação, para lista, notificações e moderação. */
export function markdownToPlainText(doc: MarkdownDoc, opts: PlainOptions): string {
  return doc
    .map((block) =>
      block.type === 'list' ? plainList(block, opts, '') : plainInline(block.children, opts)
    )
    .join('\n');
}

/**
 * Tamanho do que a pessoa escreveu: só as letras, sem marcação, marcador de lista nem
 * quebra de linha. O app conta igual com o texto do editor.
 */
export const countBodyChars = (plain: string) => plain.replace(/\s+/g, '').length;

export type DocLink = { href: string; inSpoiler: boolean };

/** Todos os links, na ordem, para a checagem e a contagem. */
export function docLinks(doc: MarkdownDoc): DocLink[] {
  const links: DocLink[] = [];
  const walk = (nodes: InlineNode[], inSpoiler: boolean) => {
    for (const node of nodes) {
      if (node.type === 'link') links.push({ href: node.href, inSpoiler });
      if ('children' in node) walk(node.children, inSpoiler || node.type === 'spoiler');
    }
  };
  const walkList = (list: ListBlock) =>
    list.items.forEach((item) => {
      walk(item.content, false);
      item.sublists.forEach(walkList);
    });
  for (const block of doc) {
    if (block.type === 'list') walkList(block);
    else walk(block.children, false);
  }
  return links;
}

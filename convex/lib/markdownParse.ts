/**
 * Leitura do markdown no servidor, com o md4c (build wasm da
 * react-native-enriched-markdown): o mesmo parser que desenha o post no app, em tempo
 * linear mesmo com entrada maliciosa. Regras em `markdown.ts`.
 *
 * Fluxo: lê a entrada → fica com a árvore permitida → escreve o canônico → relê o
 * canônico com o md4c como o app vai ler (autolink permissivo ligado, como no iOS e
 * no Android) → só aceita se a releitura for exatamente a mesma árvore. Se não for, tenta
 * de novo sem formatação (mantendo spoilers), depois sem nada, e por fim recusa.
 */
import createMd4cModule from '../../node_modules/react-native-enriched-markdown/src/web/wasm/md4c.js';

import {
  buildLink,
  countBodyChars,
  docLinks,
  escapeMarkdownText,
  INVISIBLE,
  MARKDOWN_LIMITS,
  markdownToPlainText,
  normalizeBlocks,
  safeHref,
  serializeMarkdown,
  stripFormatting,
  text,
  textWithLinks,
  withoutBreaks,
  type BlockNode,
  type InlineNode,
  type ListBlock,
  type ListItem,
  type MarkdownDoc,
  type MarkdownMode,
} from './markdown';

type AstNode = {
  type: string;
  content?: string;
  attributes?: Record<string, string>;
  children?: AstNode[];
};

type Parse = (markdown: string, permissiveAutolinks: boolean) => AstNode;

let parserPromise: Promise<Parse> | null = null;
function md4c(): Promise<Parse> {
  parserPromise ??= createMd4cModule().then((mod) => {
    const raw = mod.cwrap('parseMarkdown', 'string', ['string', ...Array(9).fill('number')]);
    // underline, latexMath, superscript, subscript, highlight, hardSoftBreaks,
    // preserveBlankLines, admonitions, permissiveAutolinks: tudo desligado como no app.
    return (markdown, permissiveAutolinks) => {
      try {
        return JSON.parse(
          raw(markdown, 0, 0, 0, 0, 0, 0, 0, 0, permissiveAutolinks ? 1 : 0) as string
        );
      } catch (error) {
        // Erro no meio do wasm (pilha, memória) pode deixar o módulo num estado ruim:
        // a próxima chamada começa com uma instância nova.
        parserPromise = null;
        throw error;
      }
    };
  });
  return parserPromise;
}

// ------------------------------------------------------------------ AST → árvore

/**
 * `strict`: leitura do canônico na verificação. Nada de achar endereço no texto nem de
 * reescrever link: o que o md4c vê tem que bater, nó por nó, com o que foi escrito.
 */
type Context = { mode: MarkdownMode; inLink: boolean; strict: boolean; nest: number };

/** Aninhamento além disso (citação dentro de citação...) vira texto: protege a pilha. */
const NEST_MAX = 24;
const deeper = (ctx: Context): Context => ({ ...ctx, nest: ctx.nest + 1 });

/** Todo o texto de um nó, sem recursão (árvore funda não estoura a pilha). */
function childText(root: AstNode): string {
  let out = '';
  const stack: AstNode[] = [root];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node.content !== undefined) out += node.content;
    else if (node.children)
      for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
  }
  return out;
}

function inline(nodes: AstNode[] | undefined, ctx: Context): InlineNode[] {
  const out: InlineNode[] = [];
  let pending = '';
  // Texto vizinho junto antes de procurar endereços (o md4c parte em entidades e escapes).
  const flush = () => {
    if (!pending) return;
    out.push(...textWithLinks(pending, ctx.inLink || ctx.strict));
    pending = '';
  };
  for (const node of nodes ?? []) {
    switch (node.type) {
      case 'Text':
        pending += node.content ?? '';
        break;
      case 'Code':
      case 'Image':
        // Código vira texto; imagem externa fura a moderação e rastreia quem abre.
        pending += childText(node);
        break;
      case 'SoftBreak':
      case 'LineBreak':
        // Quem escreveu uma linha nova quis uma linha nova.
        pending += '\n';
        break;
      default:
        if (!node.children && node.content !== undefined) {
          // HTML cru e outras folhas: texto como qualquer outro (inclusive endereços).
          pending += node.content;
          break;
        }
        flush();
        out.push(...inlineNode(node, ctx));
    }
  }
  flush();
  return out;
}

const FORMATTING: Record<string, 'strong' | 'em' | 'del' | 'spoiler'> = {
  Strong: 'strong',
  Emphasis: 'em',
  Strikethrough: 'del',
  Spoiler: 'spoiler',
};

function inlineNode(node: AstNode, outer: Context): InlineNode[] {
  if (outer.nest > NEST_MAX) return textWithLinks(childText(node), true);
  const ctx = deeper(outer);
  const format = FORMATTING[node.type];
  if (format) return [{ type: format, children: inline(node.children, ctx) }];
  if (node.type === 'Link') {
    if (ctx.inLink) return inline(node.children, ctx);
    const children = inline(node.children, { ...ctx, inLink: true });
    const url = node.attributes?.url ?? '';
    const href = safeHref(url);
    if (ctx.strict) return href === url ? [{ type: 'link', href, children }] : children;
    // Destino recusado: o texto do link fica como texto comum (com os endereços dele).
    return href ? buildLink(href, children) : inline(node.children, ctx);
  }
  // Sublinhado, marca-texto e o que mais vier: fica só o conteúdo.
  return node.children ? inline(node.children, ctx) : textWithLinks(node.content ?? '', true);
}

function blocks(nodes: AstNode[] | undefined, outer: Context, depth: number): BlockNode[] {
  const out: BlockNode[] = [];
  if (outer.nest > NEST_MAX) {
    const flat = (nodes ?? []).map(childText).join('\n');
    return flat.trim() ? [{ type: 'paragraph', children: textWithLinks(flat, true) }] : [];
  }
  const ctx = deeper(outer);
  const paragraph = (children: InlineNode[]) => {
    if (children.length > 0) out.push({ type: 'paragraph', children });
  };

  for (const node of nodes ?? []) {
    switch (node.type) {
      case 'Paragraph':
        paragraph(inline(node.children, ctx));
        break;
      case 'Heading': {
        const children = withoutBreaks(inline(node.children, ctx));
        if (ctx.mode === 'inline') paragraph(children);
        else {
          const level = Number(node.attributes?.level ?? 1);
          out.push({
            type: 'heading',
            level: Math.min(Math.max(level || 1, 1), MARKDOWN_LIMITS.headingMaxLevel),
            children,
          });
        }
        break;
      }
      case 'UnorderedList':
      case 'OrderedList': {
        const items = (node.children ?? []).filter((child) => child.type === 'ListItem');
        if (ctx.mode === 'inline' || depth >= MARKDOWN_LIMITS.listDepthMax) {
          // Fora do permitido: cada item vira um parágrafo.
          for (const item of items) out.push(...blocks(item.children, ctx, depth));
          break;
        }
        const start = Number(node.attributes?.start ?? 1);
        out.push({
          type: 'list',
          ordered: node.type === 'OrderedList',
          start: Number.isFinite(start)
            ? Math.min(Math.max(Math.trunc(start), 0), MARKDOWN_LIMITS.orderedStartMax)
            : 1,
          items: items.map((item) => listItem(item, ctx, depth + 1)),
        });
        break;
      }
      case 'CodeBlock':
        paragraph(textWithLinks(childText(node).trimEnd(), ctx.strict));
        break;
      case 'Table':
        // Cada linha vira um parágrafo com as células separadas por " | ".
        for (const row of collect(node, 'TableRow')) {
          const cells = (row.children ?? []).map((cell) => inline(cell.children, ctx));
          paragraph(cells.flatMap((cell, i) => (i > 0 ? [text(' | '), ...cell] : cell)));
        }
        break;
      case 'ThematicBreak':
        break;
      default:
        // Citação, alerta e blocos desconhecidos: fica o conteúdo.
        if (node.children?.some((child) => isBlock(child))) {
          out.push(...blocks(node.children, ctx, depth));
        } else if (node.children) {
          paragraph(inline(node.children, ctx));
        } else if (node.content) {
          paragraph(textWithLinks(node.content, ctx.strict));
        }
    }
  }
  return out;
}

const BLOCK_TYPES = new Set([
  'Paragraph',
  'Heading',
  'UnorderedList',
  'OrderedList',
  'CodeBlock',
  'Table',
  'ThematicBreak',
  'Blockquote',
]);
const isBlock = (node: AstNode) => BLOCK_TYPES.has(node.type);

function collect(node: AstNode, type: string): AstNode[] {
  if (node.type === type) return [node];
  return (node.children ?? []).flatMap((child) => collect(child, type));
}

/** Item de lista: uma linha de texto (o editor do app só faz assim) e sublistas. */
function listItem(item: AstNode, ctx: Context, depth: number): ListItem {
  const content: InlineNode[] = [];
  const sublists: ListBlock[] = [];
  for (const block of blocks(item.children, ctx, depth)) {
    if (block.type === 'list') sublists.push(block);
    else if (sublists.length === 0) {
      if (content.length > 0) content.push({ type: 'break' });
      content.push(...block.children);
    } else {
      // Texto depois de uma sublista: vai para o fim do último item dela.
      const last = sublists[sublists.length - 1].items.at(-1);
      if (last) last.content.push({ type: 'break' }, ...block.children);
    }
  }
  return { content, sublists };
}

// ------------------------------------------------------------------ entrada pública

export type PreparedMarkdown = {
  /** Markdown canônico, conferido pelo md4c: é o que fica gravado e o app desenha. */
  markdown: string;
  /** Para a lista e notificações: spoiler escondido. */
  previewText: string;
  /** Para a moderação: spoiler à mostra e destino dos links. */
  moderationText: string;
  /** Para o limite de tamanho (o app conta igual). */
  charCount: number;
  links: { href: string; inSpoiler: boolean }[];
};

const clean = (source: string) =>
  source
    .slice(0, MARKDOWN_LIMITS.sourceMax)
    .replace(/\r\n?/g, '\n')
    .replace(INVISIBLE, '')
    .replace(/\t/g, '    ')
    // Aninhamento fundo (citação dentro de lista dentro de citação...) estoura a pilha
    // do md4c: no começo da linha ficam no máximo os últimos níveis, e o recuo tem teto.
    .replace(CONTAINER_RUN, (run) =>
      [...run.matchAll(CONTAINER_MARKER)]
        .slice(-CONTAINER_MAX)
        .map((marker) => marker[1])
        .join(' ')
    )
    .replace(/^[ ]{25,}/gm, ' '.repeat(24))
    // `<` no começo do bloco abriria HTML (e o bloco sumiria do texto). No meio da linha
    // o md4c já trata como texto, e o autolink `<https://...>` continua valendo.
    .replace(/^([ >*+\-\d.)]*)</gm, '$1\\<');

const CONTAINER_MAX = 8;
/** Marcadores de citação e de lista em sequência no começo da linha. */
const CONTAINER_RUN = new RegExp(
  String.raw`^(?:[ ]*(?:>|(?:[*+-]|\d{1,9}[.)])(?=[ ]))){${CONTAINER_MAX + 1},}`,
  'gm'
);
const CONTAINER_MARKER = /[ ]*(>|[*+-]|\d{1,9}[.)])/g;

/** O canônico, relido pelo md4c como o app lê, dá exatamente esta árvore? */
function verified(doc: MarkdownDoc, parse: Parse, mode: MarkdownMode): string | null {
  const markdown = serializeMarkdown(doc);
  const reread = normalizeBlocks(
    blocks(parse(markdown, true).children, { mode, inLink: false, strict: true, nest: 0 }, 0)
  );
  return serializeMarkdown(reread) === markdown ? markdown : null;
}

const describe = (doc: MarkdownDoc, markdown: string): PreparedMarkdown => {
  const shown = markdownToPlainText(doc, { spoilers: 'show' });
  return {
    markdown,
    previewText: markdownToPlainText(doc, { spoilers: 'hide' }),
    moderationText: markdownToPlainText(doc, { spoilers: 'show', hrefs: true }),
    charCount: countBodyChars(shown),
    links: docLinks(doc),
  };
};

/** Lê, limpa e confere. Lança `Error('MARKDOWN_UNSTABLE')` se nem o texto puro passar. */
export async function prepareMarkdown(
  source: string,
  mode: MarkdownMode = 'post'
): Promise<PreparedMarkdown> {
  const input = clean(source);
  if (!input.trim()) return describe([], '');
  const parse = await md4c();
  const doc = normalizeBlocks(
    blocks(parse(input, false).children, { mode, inLink: false, strict: false, nest: 0 }, 0)
  );

  // Degraus: como veio; sem formatação mas com spoiler; sem formatação; só texto.
  const attempts: MarkdownDoc[] = [
    doc,
    stripFormatting(doc, true),
    stripFormatting(doc, false),
    normalizeBlocks([
      {
        type: 'paragraph',
        children: textWithLinks(
          markdownToPlainText(stripFormatting(doc, false), { spoilers: 'hide' }),
          true
        ),
      },
    ]),
  ];
  for (const attempt of attempts) {
    const markdown = verified(attempt, parse, mode);
    if (markdown !== null) return describe(attempt, markdown);
  }
  throw new Error('MARKDOWN_UNSTABLE');
}

/** Para textos do próprio app (seed): o nome entra escapado no canônico. */
export const escapeForMarkdown = escapeMarkdownText;

/**
 * Markdown do fórum (`convex/lib/markdown.ts`): `bun test scripts/markdown.test.ts`.
 *
 * O teste principal lê o markdown canônico com o mesmo md4c que o app usa para
 * renderizar (o build wasm da react-native-enriched-markdown, com autolink permissivo
 * ligado, como no iOS e no Android) e confere que o app só deixa clicável o que o
 * servidor checou, sem imagem nem HTML.
 */
import { beforeAll, describe, expect, test } from 'bun:test';

import { MARKDOWN_LIMITS, safeHref } from '../convex/lib/markdown';
import { prepareMarkdown } from '../convex/lib/markdownParse';
import createMd4cModule from '../node_modules/react-native-enriched-markdown/src/web/wasm/md4c.js';

type AstNode = {
  type: string;
  content?: string;
  attributes?: Record<string, string>;
  children?: AstNode[];
};

let parse: (markdown: string) => AstNode;

beforeAll(async () => {
  const mod = await createMd4cModule();
  const raw = mod.cwrap('parseMarkdown', 'string', ['string', ...Array(9).fill('number')]);
  // underline, latex, sup, sub, highlight, hardSoftBreaks, preserveBlankLines, admonitions,
  // permissiveAutolinks: como no app, com o autolink que o nativo não deixa desligar.
  parse = (markdown) => JSON.parse(raw(markdown, 0, 0, 0, 0, 0, 0, 0, 0, 1) as string);
});

const walk = (node: AstNode, visit: (node: AstNode) => void) => {
  visit(node);
  node.children?.forEach((child) => walk(child, visit));
};

/** O que o renderizador vê: links na ordem e tipos de nó. */
const rendered = (markdown: string) => {
  const links: string[] = [];
  const types = new Set<string>();
  walk(parse(markdown), (node) => {
    types.add(node.type);
    if (node.type === 'Link') links.push(node.attributes?.url ?? '');
  });
  return { links, types };
};

const FORBIDDEN_NODES = ['Image', 'Html', 'HtmlBlock', 'HtmlInline', 'CodeBlock', 'Table', 'Math'];

const expectSafe = async (input: string, mode: 'post' | 'inline' = 'post') => {
  const result = await prepareMarkdown(input, mode);
  const view = rendered(result.markdown);
  // Mesmos links, na mesma ordem: nada clicável que o servidor não tenha checado.
  expect(view.links).toEqual(result.links.map((link) => link.href));
  for (const type of FORBIDDEN_NODES) expect(view.types.has(type)).toBe(false);
  for (const { href } of result.links) expect(href).toMatch(/^https?:\/\/[^\s<>\\]+$/);
  // Reescrever de novo não muda nada (até o teto de entrada).
  if (result.markdown.length <= MARKDOWN_LIMITS.sourceMax) {
    expect((await prepareMarkdown(result.markdown, mode)).markdown).toBe(result.markdown);
  }
  return { ...result, hrefs: result.links.map((link) => link.href) };
};

describe('markdown canônico', () => {
  test('formatação permitida sobrevive', async () => {
    const r = await expectSafe(
      '# Título\n\n**negrito**, *itálico*, ~~tachado~~ e ||segredo||\n\n- a\n- b\n  - c\n\n1. um\n2. dois'
    );
    expect(r.markdown).toBe(
      '# Título\n\n**negrito**, *itálico*, ~~tachado~~ e ||segredo||\n\n- a\n- b\n  - c\n\n1. um\n2. dois'
    );
    expect(rendered(r.markdown).types.has('Spoiler')).toBe(true);
  });

  test('texto puro continua igual na leitura', async () => {
    const r = await expectSafe('Saio 22h10 * 2 vezes. 1. não é lista # nem título > nem citação');
    expect(r.previewText).toBe('Saio 22h10 * 2 vezes. 1. não é lista # nem título > nem citação');
  });

  test('HTML, imagem, código e tabela viram texto', async () => {
    const r = await expectSafe(
      '<script>alert(1)</script>\n\n<video src="https://x.com/v.mp4"></video>\n\n![rastreio](https://tracker.com/p.png)\n\n```\ncódigo\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n<img src=x onerror=alert(1)>'
    );
    // O endereço do <video> aparece como texto e, por isso, como link checado.
    expect(r.hrefs).toEqual(['https://x.com/v.mp4']);
    expect(r.previewText).toContain('<script>alert(1)</script>');
    expect(r.previewText).toContain('rastreio');
  });

  test('esquemas perigosos não viram link', async () => {
    for (const href of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'data:text/html,<b>x</b>',
      'vbscript:x',
      'file:///etc/passwd',
      'intent://x#Intent;end',
      'mailto:a@b.com',
      '//evil.com',
      'https://ufsc.br@evil.com',
      'https://user:pass@evil.com',
      'https://',
      'https://localhost',
    ]) {
      const r = await expectSafe(`[clique](${href})`);
      expect(r.hrefs).toEqual([]);
    }
  });

  test('destino com espaço não vira link com texto', async () => {
    const r = await expectSafe('[clique](https://evil.com/a b)');
    expect(r.previewText).toBe('[clique](https://evil.com/a b)');
  });

  test('entidade no destino não muda o endereço aberto', async () => {
    const r = await expectSafe('[x](https://a.com/?q=1&amp;r=2&#106;)');
    // O md4c decodifica na leitura; o canônico escapa `&`, então o app abre isto aqui.
    expect(r.hrefs).toEqual(['https://a.com/?q=1&r=2j']);
  });

  test('link com texto: destino entra na checagem', async () => {
    const r = await expectSafe(
      'veja [o edital](https://prograd.ufsc.br/edital.pdf) e [aqui](ufsc.br)'
    );
    expect(r.hrefs).toEqual(['https://prograd.ufsc.br/edital.pdf', 'https://ufsc.br']);
    expect(r.moderationText).toContain('o edital (https://prograd.ufsc.br/edital.pdf)');
  });

  test('texto que finge ser outro domínio mostra o destino real', async () => {
    const r = await expectSafe('[ufsc.br/login](https://golpe.com/login)');
    expect(r.previewText).toBe('ufsc.br/login (golpe.com/login)');
    // Cada endereço visível leva aonde diz.
    expect(r.hrefs).toEqual(['https://ufsc.br/login', 'https://golpe.com/login']);
  });

  test('mesmo domínio no texto pode', async () => {
    const r = await expectSafe('[ufsc.br](https://www.ufsc.br/)');
    expect(r.markdown).toBe('[ufsc\\.br](<https://www.ufsc.br/>)');
  });

  test('spoiler fica escondido na prévia, à mostra na moderação', async () => {
    const r = await expectSafe('o final é ||ele morre||');
    expect(r.previewText).toBe('o final é ░░░░░');
    expect(r.moderationText).toBe('o final é ele morre');
  });

  test('endereços soltos: autolink do md4c não pega texto escapado', async () => {
    const r = await expectSafe(
      'fulano@ufsc.br www.evil.com https://x.com ufsc.br arquivo.pdf node.js'
    );
    expect(r.hrefs).toEqual(['https://www.evil.com', 'https://x.com', 'https://ufsc.br']);
  });

  test('marcas de direção e controle somem', async () => {
    const r = await expectSafe('abc‮gnp.exe\u0000 ok');
    expect(r.previewText).toBe('abcgnp.exe ok');
  });

  test('título em comentário (modo inline) vira parágrafo', async () => {
    const r = await expectSafe('# oi\n\n- a', 'inline');
    expect(r.markdown).toBe('oi\n\na');
  });

  test('safeHref', async () => {
    expect(safeHref('HTTPS://UFSC.BR/x')).toBe('https://UFSC.BR/x');
    expect(safeHref('ufsc.br')).toBe('https://ufsc.br');
    expect(safeHref('ufsc')).toBeNull();
    expect(safeHref('https://a.com/"onmouseover')).toBeNull();
  });
});

describe('achados do review', () => {
  test('título Setext com link em duas linhas', async () => {
    for (const input of [
      '[a\nb](https://a.com/?a=1&amp;b=2)\n===',
      '[a\nb](https://example.com/file.&#101;xe)\n===',
    ]) {
      const r = await expectSafe(input);
      expect(r.markdown).not.toContain('\n');
    }
    // `\` no fim da linha de um título ATX: são dois blocos, e o link continua conferido.
    await expectSafe('# [a\\\nb](https://a.com)');
  });

  test('texto de link que imita outro domínio', async () => {
    for (const label of [
      'cagr.ufsc.b\u200br',
      'cagr.ufsc.b\u00adr',
      '//cagr.ufsc.br',
      '-cagr.ufsc.br',
      '.cagr.ufsc.br',
      '@cagr.ufsc.br',
      'cagr.ufs\u0441.br',
      'cagr\u2024ufsc\u2024br',
      'cagr\uff0eufsc\uff0ebr',
      'discord.gg/ufsc',
      'google.co.uk',
      'ＣＡＧＲ.ＵＦＳＣ.ＢＲ',
    ]) {
      const r = await expectSafe(`[${label}](https://evil.com)`);
      // O destino real aparece à mostra, e nenhum link com texto leva a evil.com
      // fingindo ser outra coisa.
      expect(r.previewText).toContain('(evil.com)');
      walk(parse(r.markdown), (node) => {
        if (node.type !== 'Link' || !node.attributes?.url?.includes('evil.com')) return;
        const shown: string[] = [];
        walk(node, (n) => n.content && shown.push(n.content));
        expect(shown.join('')).toBe('evil.com');
      });
    }
  });

  test('link honesto continua com texto', async () => {
    for (const [label, href] of [
      ['o edital', 'https://prograd.ufsc.br/edital.pdf'],
      ['edital.pdf', 'https://prograd.ufsc.br/edital.pdf'],
      ['prograd.ufsc.br', 'https://ufsc.br/x'],
      ['UFSC.br', 'https://ufsc.br'],
    ]) {
      const r = await expectSafe(`[${label}](${href})`);
      expect(r.previewText).toBe(label);
    }
  });

  test('espaço Unicode e invisíveis no destino', async () => {
    for (const href of ['https://a.com/\u00a0x', 'https://a.com/\u2028', 'https://a\u200b.com']) {
      const r = await expectSafe(`[x](<${href}>)`);
      expect(r.hrefs.every((h) => !/[\s\u200b]/u.test(h))).toBe(true);
    }
  });

  test('link dentro de spoiler é marcado', async () => {
    const r = await prepareMarkdown('||veja [isso](https://a.com)|| e https://b.com');
    expect(r.links).toEqual([
      { href: 'https://a.com', inSpoiler: true },
      { href: 'https://b.com', inSpoiler: false },
    ]);
  });

  test('HTML em bloco não some', async () => {
    const r = await expectSafe('<div>texto importante</div>');
    expect(r.previewText).toBe('<div>texto importante</div>');
  });

  test('entrada maliciosa é linear', async () => {
    for (const input of [
      'a-'.repeat(5000),
      '||a' + ' ||a'.repeat(2499),
      '_a_'.repeat(3333),
      '*a '.repeat(3333),
      '['.repeat(5000) + ']'.repeat(5000),
      '[a]('.repeat(2500),
      '- a\n'.repeat(2500),
      '> '.repeat(5000),
      '**'.repeat(5000),
      '>'.repeat(9000) + 'x',
      '**'.repeat(2400) + 'x' + '**'.repeat(2400),
      '*_'.repeat(2400) + 'x' + '_*'.repeat(2400),
      '[x]('.repeat(2000) + 'https://a.com' + ')'.repeat(2000),
    ]) {
      const start = performance.now();
      await expectSafe(input);
      expect(performance.now() - start).toBeLessThan(250);
    }
  });
});

describe('achados do segundo review', () => {
  test('aninhamento fundo não estoura nem envenena o parser', async () => {
    const deep = [
      '- '.repeat(4999) + 'a',
      '1. '.repeat(3333) + 'a',
      '- ' + '>'.repeat(9997) + 'a',
      '> - '.repeat(2499) + 'a',
      Array.from({ length: 120 }, (_, i) => ' '.repeat(i * 2) + '- a').join('\n'),
    ];
    for (let round = 0; round < 30; round++) {
      for (const input of deep) await expectSafe(input);
    }
    const r = await prepareMarkdown('**ainda funciona**');
    expect(r.markdown).toBe('**ainda funciona**');
  });

  test('mais truques de texto de link', async () => {
    for (const label of [
      'ufsc.b\u034fr',
      'cagr.\u034fufsc.\u034fbr',
      'ufsc.b\ufe0fr',
      'cagr.\u{e0020}ufsc.\u{e0020}br',
      'cagr.\u17b4ufsc.\u17b4br',
      'cagr.\u200aufsc.\u200abr',
      'ufsc.b\u200ar',
      'cagr\ua4f8ufsc\ua4f8br',
      'cagr\u06d4ufsc\u06d4br',
      'cagr\u2027ufsc\u2027br',
      'cagr\u00b7ufsc\u00b7br',
      'cagr\u22c5ufsc\u22c5br',
      'https://ufsc.br-acesso',
      'ufsc.br-login',
      'ufsc.br2026',
    ]) {
      const r = await expectSafe(`[${label}](https://evil.com/login)`);
      expect(r.previewText).toContain('(evil.com/login)');
    }
    for (const [label, href] of [
      ['google.com', 'https://sites.google.com/view/golpe'],
      ['github.io', 'https://attacker.github.io'],
    ]) {
      const r = await expectSafe(`[${label}](${href})`);
      expect(r.previewText).toContain(' (');
    }
  });

  test('links honestos comuns continuam com texto', async () => {
    for (const [label, href] of [
      ['edital.pdf', 'https://moodle.ufsc.br/mod/resource/view.php?id=12345'],
      ['apostila.pdf', 'https://drive.google.com/file/d/1abc/view'],
      ['relatório.pdf', 'https://prograd.ufsc.br/relat%C3%B3rio.pdf'],
      ['Node.js', 'https://nodejs.org'],
      ['Aula 1.Introdução', 'https://moodle.ufsc.br/course/1'],
      ['o site da UFSC', 'https://ufsc.br'],
      ['ufsc.br', 'https://prograd.ufsc.br/x'],
    ]) {
      const r = await expectSafe(`[${label}](${href})`);
      expect(r.previewText).toBe(label);
    }
  });

  test('regex de domínio é linear', async () => {
    const { labelMisleads } = await import('../convex/lib/markdown');
    const { splitLinks } = await import('../convex/lib/links');
    for (const run of [
      () => labelMisleads('a-b.'.repeat(2490) + '1', 'https://a.com'),
      () => splitLinks('a.'.repeat(4999) + '1'),
      () => splitLinks('a-'.repeat(4999) + '.com'),
    ]) {
      const start = performance.now();
      run();
      expect(performance.now() - start).toBeLessThan(30);
    }
    const start = performance.now();
    await expectSafe('[' + 'a-b.'.repeat(2485) + '1 x.yz](https://evil.com)');
    expect(performance.now() - start).toBeLessThan(100);
  });

  test('listas separadas por linha horizontal não perdem a formatação', async () => {
    const r = await expectSafe('- ||segredo||\n\n---\n\n- **b**');
    expect(r.markdown).toBe('- ||segredo||\n- **b**');
  });

  test('`<` em código no meio da linha não ganha barra', async () => {
    const r = await expectSafe('veja `<script>` aqui');
    expect(r.previewText).toBe('veja <script> aqui');
  });
});

describe('fuzz', () => {
  // Gerador determinístico: o mesmo conjunto de casos em toda execução.
  let seed = 0x5eed;
  const random = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const PIECES = [
    '*',
    '**',
    '_',
    '~',
    '~~',
    '||',
    '|',
    '[',
    ']',
    '(',
    ')',
    '<',
    '>',
    '!',
    '#',
    '# ',
    '- ',
    '1. ',
    '`',
    '```',
    '\\',
    '\n',
    '\n\n',
    '  ',
    ' ',
    'a',
    'texto',
    'ufsc.br',
    'www.x.com',
    'https://a.com/x_(y)',
    'javascript:',
    'a@b.com',
    '](https://e.com)',
    '[t](',
    '&amp;',
    '&#106;',
    '<b>',
    '</b>',
    '$',
    '==',
    '^',
    '\t',
    '    ',
    '> ',
    '***',
    'ç',
    '😀',
    '‮',
  ];
  const sample = () => {
    const length = 1 + Math.floor(random() * 30);
    let out = '';
    for (let i = 0; i < length; i++) out += PIECES[Math.floor(random() * PIECES.length)];
    return out;
  };

  test('3000 entradas aleatórias', async () => {
    for (let i = 0; i < 3000; i++) {
      const input = sample();
      try {
        await expectSafe(input);
      } catch (error) {
        throw new Error(`Falhou para ${JSON.stringify(input)}: ${String(error)}`);
      }
    }
  });
});

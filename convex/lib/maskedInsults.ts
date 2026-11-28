/**
 * Xingamentos disfarçados ("filho ** ****", "pa* no teu c*", "v t n c", "c0rn0").
 *
 * O modelo da moderação lê o texto como está e não reconstrói o que foi escondido
 * com asterisco, número no lugar de letra ou letra espaçada, então essa checagem
 * roda antes dele, sem IA. Ela barra:
 * - frases de xingamento conhecidas, escritas por extenso ou mascaradas;
 * - siglas de xingamento (vtnc, vsf, pnc...);
 * - insultos a pessoas quando vêm mascarados ("arromb*do") ou com "seu/sua" na frente.
 *
 * Palavrão solto sem alvo ("porra, que prova") continua com o modelo, que decide pelo contexto.
 */

/** Caracteres usados para esconder letras. `?`, `.` e `-` ficam de fora: são pontuação comum. */
const MASK = '*#_•';
const MASK_RUN = /[*#_•]+/g;

const LEET: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
};

/** Insultos dirigidos a pessoas (já sem acento). */
const INSULTS = [
  'puta',
  'putinha',
  'vadia',
  'piranha',
  'arrombado',
  'arrombada',
  'desgracado',
  'desgracada',
  'vagabundo',
  'vagabunda',
  'cuzao',
  'otario',
  'otaria',
  'viado',
  'retardado',
  'retardada',
  'corno',
  'corna',
  'babaca',
  'imbecil',
  'escroto',
  'escrota',
  'macaco',
  'macaca',
  'filhodaputa',
];

const ACRONYMS = ['vtnc', 'vtmnc', 'vsf', 'vsfd', 'pnc', 'tnc', 'tmnc'];

/** Frase grudada numa palavra só ("filhodaputa", ou "f i l h o d a p u t a" já juntado). */
const JOINED = [
  'filhodaputa',
  'filhadaputa',
  'tomarnocu',
  'tomanocu',
  'paunocu',
  'paunoteucu',
  'vaisefoder',
  'vaisefuder',
  'vaitefoder',
  'vaitefuder',
];

type Slot = { words: string[]; optional?: boolean };
const slot = (words: string, optional = false): Slot => ({ words: words.split(' '), optional });

const PHRASES: Slot[][] = [
  [slot('filho filha fio fia fi'), slot('da de d duma'), slot('puta pvta putana rapariga quenga')],
  [
    slot('vai va', true),
    slot('tomar toma tomando tomano'),
    slot('no nu'),
    slot('teu seu', true),
    slot('cu cuzinho rabo'),
  ],
  [slot('pau rola piroca pica'), slot('no nu'), slot('teu seu', true), slot('cu cuzinho')],
  [slot('vai va'), slot('se te'), slot('foder fuder fode fude foda fuda')],
  [slot('chupa chupe mama mame'), slot('meu minha', true), slot('pau rola piroca pica')],
  [slot('enfia enfie soca soque'), slot('no nu'), slot('teu seu', true), slot('cu rabo')],
  [slot('seu sua teu tua'), { words: INSULTS }],
];

/** Letra repetida conta uma vez só ("puuuta", "arrombado" → "arombado"), dos dois lados. */
const squeeze = (word: string) => word.replace(/([a-z])\1+/g, '$1');

type Token = {
  /** Texto normalizado, com as máscaras mantidas. */
  text: string;
  /** Tinha máscara ou número/símbolo no lugar de letra. */
  disguised: boolean;
  /** Letras visíveis. */
  letters: number;
};

function tokenize(text: string): Token[] {
  const words = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .split(new RegExp(`[^a-z0-9@$${MASK.replace(/[*#_]/g, '\\$&')}]+`))
    .filter(Boolean);

  const tokens: Token[] = [];
  for (const raw of words) {
    // Número só vira letra dentro de palavra (2024 continua número).
    const hasLetter = /[a-z]/.test(raw);
    let leet = false;
    const mapped = hasLetter
      ? raw.replace(/[0-9@$]/g, (c) => {
          const letter = LEET[c];
          if (!letter) return c;
          leet = true;
          return letter;
        })
      : raw;
    if (/[0-9@$]/.test(mapped)) continue;
    const text = squeeze(mapped);
    const masked = new RegExp(`[${MASK}]`).test(text);
    tokens.push({
      text,
      disguised: masked || leet,
      letters: text.replace(MASK_RUN, '').length,
    });
  }

  // Letras soltas em sequência ("v s f", "f.d.p", "p u t a") viram uma palavra.
  const joined: Token[] = [];
  for (let i = 0; i < tokens.length;) {
    let j = i;
    while (j < tokens.length && tokens[j].text.length === 1 && tokens[j].letters === 1) j++;
    if (j - i >= 3) {
      const text = squeeze(
        tokens
          .slice(i, j)
          .map((t) => t.text)
          .join('')
      );
      joined.push({ text, disguised: true, letters: text.length });
      i = j;
    } else {
      joined.push(tokens[i]);
      i++;
    }
  }
  return joined;
}

const patternCache = new Map<string, RegExp>();

/** "pa*" vira /^pa[a-z]{1,2}$/: cada trecho mascarado cobre de k-1 a k+1 letras. */
function tokenPattern(token: string): RegExp {
  let pattern = patternCache.get(token);
  if (!pattern) {
    const fullyMasked = !/[a-z]/.test(token);
    const body = token.replace(MASK_RUN, (run) =>
      fullyMasked
        ? `[a-z]{${run.length}}`
        : `[a-z]{${Math.max(1, run.length - 1)},${run.length + 1}}`
    );
    pattern = new RegExp(`^${body}$`);
    patternCache.set(token, pattern);
  }
  return pattern;
}

function tokenMatches(token: Token, word: string) {
  const target = squeeze(word);
  if (!token.disguised || token.letters === token.text.length) return token.text === target;
  return tokenPattern(token.text).test(target);
}

function matchPhrase(tokens: Token[], start: number, slots: Slot[]): number | null {
  const step = (ti: number, si: number, seen: Token[]): Token[] | null => {
    if (si === slots.length) return seen;
    const current = slots[si];
    const token = tokens[ti];
    if (token && current.words.some((word) => tokenMatches(token, word))) {
      const found = step(ti + 1, si + 1, [...seen, token]);
      if (found) return found;
    }
    return current.optional ? step(ti, si + 1, seen) : null;
  };
  const used = step(start, 0, []);
  // Frase toda de asteriscos não conta: alguma palavra precisa estar legível.
  if (!used || !used.some((t) => t.letters >= 2)) return null;
  return used.length;
}

/** O texto tem xingamento disfarçado (ou frase de xingamento conhecida)? */
export function hasMaskedInsult(text: string): boolean {
  const tokens = tokenize(text);
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const readable = token.letters === token.text.length;
    if (readable && ACRONYMS.includes(token.text)) return true;
    if (readable && JOINED.some((joined) => token.text.includes(squeeze(joined)))) return true;
    if (token.disguised && token.letters >= 2 && INSULTS.some((w) => tokenMatches(token, w)))
      return true;
    if (PHRASES.some((phrase) => matchPhrase(tokens, i, phrase) !== null)) return true;
  }
  return false;
}

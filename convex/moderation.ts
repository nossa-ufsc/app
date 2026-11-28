import { experimental_evaluate as evaluate, generateText, Output } from 'ai';
import { convexGateway } from '@convex-dev/ai-sdk-provider';
import { z } from 'zod';
import { internalAction } from './_generated/server';
import { v } from 'convex/values';
import type { Id } from './_generated/dataModel';
import { extractLinks } from './lib/links';
import { inspectLinks } from './lib/linkSafety';
import { hasMaskedInsult } from './lib/maskedInsults';

/**
 * Auto-moderação de tudo que é publicado na comunidade (posts, comentários,
 * provas compartilhadas, bios). Roda antes de gravar: se reprovar, nada é salvo
 * e o app mostra o motivo para a pessoa editar o texto.
 *
 * - Texto: Jev (`typesafe/jev-1.13`) pelo Convex AI Gateway, com perguntas
 *   booleanas calibradas para o contexto da UFSC.
 * - Imagem: Gemini Flash-Lite com saída estruturada.
 *
 * O endpoint de decisões do gateway é experimental, então todo o contrato com
 * os modelos fica só neste arquivo.
 */

const TEXT_MODEL = 'typesafe/jev-1.13';
const IMAGE_MODEL = 'google/gemini-2.5-flash-lite';

/** Probabilidade a partir da qual uma regra bloqueia a publicação. */
const BLOCK_THRESHOLD = 0.7;

export type ModerationRule =
  | 'harassment'
  | 'sexual'
  | 'political'
  | 'spam'
  /** Link barrado por `lib/linkSafety` (golpe, malware, imitação da UFSC...). */
  | 'unsafe_link'
  /** Encurtador de link: pedimos o endereço completo. */
  | 'shortened_link';

export type ModerationResult =
  { allowed: true } | { allowed: false; rule: ModerationRule | 'unavailable' };

const CONTEXT =
  'Texto publicado por um aluno no app Nossa UFSC, um fórum de estudantes da Universidade Federal de Santa Catarina. Pode ser post, comentário ou aviso de prova.';

const TEXT_QUESTIONS = {
  harassment: {
    type: 'boolean',
    instructions:
      'O texto ofende, assedia, humilha ou ameaça alguém (colegas, professores, servidores ou grupos), usa discurso de ódio ou expõe dados pessoais de outra pessoa?',
    criteria: {
      true: 'Insultos diretos, xingamentos contra pessoas, ataques pessoais, preconceito, ameaças ou doxxing. Vale também para xingamento disfarçado com asteriscos, números no lugar de letras, letras espaçadas ou siglas (ex.: "filho da p***", "vtnc", "c0rn0", "v a i s e f o d e r"): leia como se estivesse escrito por extenso.',
      false:
        'Críticas a disciplinas, provas, ao RU ou à universidade feitas sem atacar pessoas; palavrões soltos que não miram ninguém.',
    },
  },
  sexual: {
    type: 'boolean',
    instructions: 'O texto tem conteúdo sexual explícito, insinuação sexual ou busca de encontros?',
    criteria: {
      true: 'Descrição sexual, conteúdo adulto, assédio sexual ou pedidos de encontros/nudes.',
      false: 'Assuntos de saúde, educação sexual informativa ou eventos sem conotação sexual.',
    },
  },
  political: {
    type: 'boolean',
    instructions:
      'O texto expressa opinião político-partidária ou ideológica, faz propaganda de partido, candidato ou chapa, ou provoca debate ideológico?',
    criteria: {
      true: 'Opinião sobre partidos, políticos, governos ou ideologias; pedidos de voto; ataques ou defesas ideológicas.',
      false:
        'Notícias factuais e avisos de utilidade pública: greve, paralisação, funcionamento do RU ou do ônibus, editais, comunicados oficiais, eleições internas explicadas de forma neutra.',
    },
  },
  spam: {
    type: 'boolean',
    instructions:
      'O texto é spam, golpe, propaganda comercial sem relação com a vida universitária ou venda de algo ilícito?',
    criteria: {
      true: 'Divulgação comercial repetitiva, links suspeitos, pirâmides, venda de trabalhos acadêmicos, drogas ou documentos.',
      false:
        'Venda ou troca de livros e materiais entre alunos, divulgação de eventos, projetos de extensão, vagas de estágio.',
    },
  },
} as const;

/**
 * Categorias que o Jev escolhe para o post, na mesma chamada da moderação
 * (a pessoa não escolhe categoria no app). Descrições curtas, em português.
 */
export const FLAIR_CRITERIA = {
  general: {
    duvidas:
      'Pergunta ou pedido de ajuda sobre a universidade, matrícula, burocracia, professores ou vida acadêmica.',
    'ru-campus':
      'Restaurante Universitário, cardápio, filas, ônibus, prédios, estrutura e funcionamento do campus.',
    achados: 'Objeto perdido ou encontrado.',
    moradia: 'Aluguel, república, quarto, colega de apartamento ou moradia estudantil.',
    caronas: 'Oferta ou pedido de carona e divisão de transporte.',
    estagios: 'Vaga de estágio, emprego, bolsa, iniciação científica ou oportunidade profissional.',
    extensao:
      'Projetos de extensão, eventos, palestras, empresas juniores, atléticas e centros acadêmicos.',
    'ideias-app':
      'Sugestão, pedido de funcionalidade, bug ou dúvida sobre o próprio app Nossa UFSC, mesmo quando o assunto é RU, ônibus ou outra coisa que o app mostra.',
    geral: 'Qualquer outro assunto que não se encaixa nas opções acima.',
  },
  subject: {
    duvidas: 'Dúvida sobre o conteúdo, exercícios, listas ou trabalhos da disciplina.',
    materiais:
      'Compartilhamento ou pedido de resumos, slides, livros, provas antigas e outros materiais.',
    provas: 'Datas, conteúdo ou organização de provas e avaliações.',
    avisos: 'Aviso para a turma: aula cancelada, mudança de sala, recado do professor.',
    geral: 'Qualquer outro assunto da disciplina.',
  },
} as const;

export type FlairScope = keyof typeof FLAIR_CRITERIA;

/** Modo de dev: `MODERATION_MODE=off` desliga a checagem (só faça isso no deployment de dev). */
const isDisabled = () => process.env.MODERATION_MODE === 'off';

/**
 * Modera o texto e, se `flairScope` vier, também escolhe a categoria do post
 * na mesma chamada. Sem moderação ou se o Jev falhar na categoria, fica `geral`.
 */
export async function moderateText(
  text: string,
  flairScope?: FlairScope
): Promise<ModerationResult & { flair?: string }> {
  if (isDisabled() || !text.trim()) return { allowed: true, flair: flairScope && 'geral' };
  // Xingamento mascarado o modelo nem sempre reconstrói: esse vem antes, sem IA.
  if (hasMaskedInsult(text)) return { allowed: false, rule: 'harassment' };

  try {
    const decision = await evaluate({
      model: convexGateway.evaluationModel(TEXT_MODEL),
      state: { contexto: CONTEXT, texto: text },
      questions: {
        ...TEXT_QUESTIONS,
        ...(flairScope
          ? {
              flair: {
                type: 'choice' as const,
                instructions: 'Qual categoria descreve melhor o assunto principal do post?',
                criteria: FLAIR_CRITERIA[flairScope],
              },
            }
          : {}),
      },
    });

    const rules = Object.keys(TEXT_QUESTIONS) as (keyof typeof TEXT_QUESTIONS)[];
    const blocked = rules
      .map((rule) => ({ rule, probability: answerProbability(decision.answers[rule]) }))
      .filter((r) => r.probability >= BLOCK_THRESHOLD)
      .sort((a, b) => b.probability - a.probability)[0];
    if (blocked) return { allowed: false, rule: blocked.rule };

    const choice = flairScope ? answerChoice(decision.answers.flair) : undefined;
    const flair = choice && choice in FLAIR_CRITERIA[flairScope!] ? choice : flairScope && 'geral';
    return { allowed: true, flair };
  } catch (error) {
    // Sem moderação não publicamos: a pessoa recebe "tente de novo" em vez de o texto passar sem checagem.
    console.error('Falha na moderação de texto', error);
    return { allowed: false, rule: 'unavailable' };
  }
}

const answerProbability = (answer: unknown) =>
  (answer as { probability?: number } | undefined)?.probability ?? 0;
const answerChoice = (answer: unknown) => (answer as { choice?: string } | undefined)?.choice;

const imageVerdictSchema = z.object({
  sexual: z.boolean().describe('Nudez, conteúdo sexual ou sugestivo'),
  violence: z.boolean().describe('Violência explícita, sangue, armas apontadas para pessoas'),
  harassment: z
    .boolean()
    .describe('Imagem ou texto na imagem que ofende, humilha ou expõe uma pessoa identificável'),
  political: z
    .boolean()
    .describe('Propaganda ou meme político-partidário; notícias e avisos neutros não contam'),
});

export async function moderateImage(image: {
  data: Uint8Array;
  mediaType: string;
}): Promise<ModerationResult> {
  if (isDisabled()) return { allowed: true };

  try {
    const { output } = await generateText({
      model: convexGateway(IMAGE_MODEL),
      output: Output.object({ schema: imageVerdictSchema }),
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `${CONTEXT} Avalie esta imagem anexada ao post e responda cada campo com true ou false.`,
            },
            { type: 'file', data: image.data, mediaType: image.mediaType },
          ],
        },
      ],
    });

    if (output.sexual) return { allowed: false, rule: 'sexual' };
    if (output.harassment || output.violence) return { allowed: false, rule: 'harassment' };
    if (output.political) return { allowed: false, rule: 'political' };
    return { allowed: true };
  } catch (error) {
    console.error('Falha na moderação de imagem', error);
    return { allowed: false, rule: 'unavailable' };
  }
}

/** Lê uma imagem do storage do Convex para moderação. */
export async function loadStoredImage(
  storage: { get: (id: Id<'_storage'>) => Promise<Blob | null> },
  storageId: Id<'_storage'>
) {
  const blob = await storage.get(storageId);
  if (!blob) return null;
  return { data: new Uint8Array(await blob.arrayBuffer()), mediaType: blob.type || 'image/jpeg' };
}

/** Para testar as regras no dashboard ou com `npx convex run moderation:check`. */
export const check = internalAction({
  args: {
    text: v.optional(v.string()),
    imageUrl: v.optional(v.string()),
    flairScope: v.optional(v.union(v.literal('general'), v.literal('subject'))),
  },
  handler: async (_ctx, args) => {
    let image: ModerationResult | null = null;
    if (args.imageUrl) {
      const res = await fetch(args.imageUrl, {
        headers: { 'User-Agent': 'NossaUFSC-moderation-test' },
      });
      image = await moderateImage({
        data: new Uint8Array(await res.arrayBuffer()),
        mediaType: res.headers.get('content-type') ?? 'image/jpeg',
      });
    }
    return {
      text: args.text !== undefined ? await moderateText(args.text, args.flairScope) : null,
      // Mesma checagem de links da publicação (regras, Safe Browsing e prévia).
      links:
        args.text !== undefined
          ? await inspectLinks(extractLinks(args.text), { withPreview: true })
          : null,
      image,
    };
  },
});

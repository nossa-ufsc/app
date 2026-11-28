/**
 * Conteúdo FALSO para testar a comunidade no Convex de dev: alunos fictícios (com e
 * sem foto), posts no fórum geral e nas salas das matérias, comentários com
 * respostas, votos, colegas de turma e prazos compartilhados.
 *
 *   npx convex run devSeed:seed '{"campus":"florianopolis"}'
 *   npx convex run devSeed:seed '{"campus":"florianopolis","semester":20271}'
 *   npx convex run devSeed:unseed
 *
 * Só roda com ALLOW_DEV_LOGIN=true (nunca em produção). Todo aluno falso tem matrícula
 * começando com "seed-", e `unseed` apaga eles e tudo o que criaram (posts,
 * comentários, votos, matrículas, prazos, denúncias, bloqueios e arquivos).
 * Sem `semester`, popula as salas da conta de revisão/dev (`DEMO_ROOM_SEMESTER = 10001`).
 */
import { v } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { internalAction, internalMutation } from './_generated/server';
import { DEMO_ROOM_SEMESTER } from './authInternal';
import { DEMO_REVIEWER_SUBJECTS } from './lib/cagr';
import { computeHotScore } from './lib/community';
import { campusValidator, linkPreviewValidator } from './validators';
import { escapeForMarkdown, prepareMarkdown } from './lib/markdownParse';
import { inspectLinks, type LinkPreview } from './lib/linkSafety';

const SEED_PREFIX = 'seed-';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const assertDev = () => {
  if (process.env.ALLOW_DEV_LOGIN !== 'true') {
    throw new Error('devSeed só roda no deployment de dev (ALLOW_DEV_LOGIN=true).');
  }
};

// ---------- elenco ----------

type Person = {
  key: string;
  name: string;
  /** Nome de exibição; sem ele, os dois primeiros nomes. */
  displayName?: string;
  course: string;
  bio?: string;
  /** Índice do retrato em i.pravatar.cc; sem ele, o app mostra as iniciais. */
  photo?: number;
  instagram?: string;
  badges?: string[];
};

const PEOPLE: Person[] = [
  {
    key: 'ana',
    name: 'Ana Beatriz Souza',
    course: 'Ciência da Computação',
    bio: 'Monitora de POO. Café, Kotlin e trilhas no Morro da Cruz.',
    photo: 47,
    instagram: 'ana.bsouza',
    badges: ['verified_ufsc'],
  },
  {
    key: 'lucas',
    name: 'Lucas Martins',
    course: 'Ciência da Computação',
    bio: 'Segundo semestre, tentando sobreviver a Cálculo 2.',
    photo: 12,
  },
  {
    key: 'mariana',
    name: 'Mariana Costa',
    course: 'Engenharia Elétrica',
    bio: 'Circuitos de dia, violão de noite.',
    photo: 32,
    badges: ['verified_ufsc'],
  },
  { key: 'pedro', name: 'Pedro Henrique Alves', course: 'Sistemas de Informação', photo: 59 },
  {
    key: 'julia',
    name: 'Júlia Ramos',
    course: 'Ciência da Computação',
    bio: 'PET Computação • extensão em robótica nas escolas',
    photo: 44,
    instagram: 'juramos',
  },
  { key: 'gabriel', name: 'Gabriel Nunes', course: 'Engenharia de Controle e Automação' },
  {
    key: 'carol',
    name: 'Carolina Ferreira',
    course: 'Matemática',
    bio: 'Monitora de Cálculo. Pode mandar dúvida!',
    photo: 26,
    badges: ['verified_ufsc', 'contributor'],
  },
  { key: 'rafa', name: 'Rafael Oliveira', course: 'Ciência da Computação', photo: 68 },
  {
    key: 'bia',
    name: 'Beatriz Lima',
    course: 'Física',
    bio: 'Laboratório de óptica • Física I é amor',
    photo: 9,
  },
  { key: 'thiago', name: 'Thiago Pereira', course: 'Ciência da Computação' },
  // Casos extremos para testar layout: nome no limite de 60 caracteres, curso longo.
  {
    key: 'longo',
    name: 'Maria Eduarda Albuquerque de Vasconcelos Cavalcanti Souza',
    displayName: 'Maria Eduarda Albuquerque de Vasconcelos Cavalcanti Souza',
    course: 'Engenharia de Controle e Automação (Noturno)',
    bio: 'Bio comprida de propósito para ver como o perfil quebra linhas: monitora de Cálculo, PET, extensão em robótica, atlética, coral e ainda arruma tempo pra surfar na Joaquina.',
    photo: 5,
    badges: ['verified_ufsc', 'contributor', 'pioneer', 'veteran'],
  },
  { key: 'w', name: 'Wu', displayName: 'Wu', course: 'Física' },
];

// ---------- fórum geral ----------

type SeedComment = { by: string; body: string; ago: number; replies?: SeedComment[] };
type SeedPost = {
  by: string;
  flair: string;
  title: string;
  body: string;
  /** Horas atrás. */
  ago: number;
  image?: string;
  /** Várias imagens (anexos novos), na ordem. */
  images?: string[];
  /** Anexa o PDF de teste com este nome (só nas salas). */
  pdf?: string;
  voters?: string[];
  comments?: SeedComment[];
  /** Só nas salas: post visível só para a turma. */
  onlyGroup?: boolean;
};

const GENERAL_POSTS: SeedPost[] = [
  {
    by: 'bia',
    flair: 'geral',
    ago: 2,
    title: 'Onde achar as datas do semestre',
    body: 'Juntei os links que mais uso: o portal da UFSC (https://ufsc.br) e o calendário do DAE em dae.ufsc.br. Se alguém tiver outro útil, manda nos comentários!',
    voters: ['lucas', 'ana', 'rafa'],
    comments: [
      {
        by: 'lucas',
        ago: 1,
        body: 'O código do app é aberto: https://github.com/expo/expo é a base que ele usa.',
      },
      {
        by: 'julia',
        ago: 1,
        body: 'Pra BU: https://portal.bu.ufsc.br (horário e renovação de livros).',
        replies: [{ by: 'bia', ago: 0.5, body: 'Boa, adicionei na lista!' }],
      },
    ],
  },
  {
    by: 'longo',
    flair: 'ideias-app',
    ago: 1,
    title:
      'Sugestão: seria muito útil se o app mostrasse também os horários dos ônibus intercampi e o cardápio do jantar junto com as aulas da noite',
    body: 'Texto longo de propósito. Quem estuda à noite precisa ver tudo de uma vez: a última aula termina 22h, o RU fecha 19h e o ônibus pro Centro sai 22h10. Hoje eu abro três apps diferentes pra montar isso na cabeça, e um resumo só no fim do dia resolveria.',
    voters: ['ana', 'lucas', 'w'],
    comments: [
      {
        by: 'w',
        ago: 1,
        body: 'Concordo.',
        replies: [
          {
            by: 'longo',
            ago: 0.5,
            body: 'Valeu! E dava pra ter um aviso quando o ônibus estiver atrasado, porque na chuva ele sempre atrasa uns 15 minutos e a gente fica esperando no ponto sem saber se já passou ou não.',
          },
        ],
      },
      {
        by: 'longo',
        ago: 0.8,
        body: 'Comentário comprido de teste: Lorem ipsum não, vamos de português mesmo. A ideia é ver se o nome gigante, o curso e a hora cabem na mesma linha sem empurrar nada pra fora da tela.',
      },
    ],
  },
  {
    by: 'julia',
    flair: 'achados',
    ago: 3,
    images: ['achados-garrafa', 'achados-garrafa-2', 'achados-garrafa-3'],
    title: 'Achei uma garrafa azul no CTC, bloco B',
    body: 'Estava na sala 103 depois da aula das 10h. Deixei na secretaria do INE, é só falar que é sua e descrever o adesivo.',
    voters: ['ana', 'lucas', 'rafa'],
    comments: [
      {
        by: 'pedro',
        ago: 2,
        body: 'Acho que é do meu colega! Vou avisar ele.',
        replies: [{ by: 'julia', ago: 1, body: 'Boa, fica lá até sexta.' }],
      },
    ],
  },
  {
    by: 'mariana',
    flair: 'caronas',
    ago: 6,
    title: 'Carona pra Joinville sexta 18h',
    body: 'Saio da Reitoria, tenho 3 vagas. Divide a gasolina, combina pelo app. Volto domingo à noite.',
    voters: ['gabriel', 'bia'],
    comments: [
      { by: 'gabriel', ago: 5, body: 'Tem como me pegar na Lauro Linhares?' },
      {
        by: 'thiago',
        ago: 4,
        body: 'Quero uma vaga pra ida!',
        replies: [{ by: 'mariana', ago: 3, body: 'Fechado, te chamo no direct.' }],
      },
    ],
  },
  {
    by: 'carol',
    flair: 'duvidas',
    ago: 20,
    title: 'Biblioteca Central abre no sábado durante as provas?',
    body: 'Queria estudar lá no fim de semana antes da P2 de Cálculo. Alguém sabe o horário de dezembro?',
    voters: ['lucas', 'bia', 'ana', 'thiago'],
    comments: [
      { by: 'ana', ago: 18, body: 'Ano passado abriu das 8h às 13h nos sábados de dezembro.' },
      {
        by: 'rafa',
        ago: 15,
        body: 'O site da BU costuma publicar o horário especial uma semana antes: https://portal.bu.ufsc.br',
      },
    ],
  },
  {
    by: 'pedro',
    flair: 'moradia',
    ago: 30,
    image: 'moradia-quarto',
    title: 'Vaga em quarto no Pantanal, R$ 850 com contas',
    body: 'Apartamento com mais 2 estudantes de CC, 10 min a pé da UFSC. Quarto mobiliado, internet de 500 mega. Disponível a partir de janeiro.',
    voters: ['lucas'],
    comments: [{ by: 'thiago', ago: 26, body: 'Aceita pet? Tenho um gato bem tranquilo.' }],
  },
  {
    by: 'ana',
    flair: 'estagios',
    ago: 46,
    title: 'Vagas de estágio em desenvolvimento no Sapiens Parque',
    body: 'Empresa de software procurando estagiário de 20h, remoto ou híbrido. Requisito: estar a partir da 3ª fase. Mando o link pra quem comentar.',
    voters: ['lucas', 'julia', 'rafa', 'thiago', 'pedro'],
    comments: [
      { by: 'rafa', ago: 44, body: 'Tenho interesse! Estou na 4ª fase.' },
      {
        by: 'lucas',
        ago: 40,
        body: 'Aceita da 2ª fase?',
        replies: [
          {
            by: 'ana',
            ago: 39,
            body: 'Pediram 3ª em diante, mas vale mandar. As vagas do parque ficam em sapiensparque.com.br',
          },
        ],
      },
    ],
  },
  {
    by: 'bia',
    flair: 'ru-campus',
    ago: 52,
    image: 'ru-fila',
    title: 'Fila do RU hoje passou do bosque',
    body: 'Cheguei 11h40 e só almocei 12h35. Alguém sabe se vão abrir a segunda linha do buffet?',
    voters: ['carol', 'gabriel', 'mariana'],
    comments: [{ by: 'gabriel', ago: 50, body: 'Depois das 13h costuma estar tranquilo.' }],
  },
  {
    by: 'gabriel',
    flair: 'extensao',
    ago: 70,
    image: 'extensao-robotica',
    title: 'Oficina de robótica para escolas públicas precisa de voluntários',
    body: 'Projeto de extensão do CTC. Sábados de manhã, 2 horas, conta como hora de extensão. Não precisa saber programar.',
    voters: ['julia', 'ana', 'mariana', 'carol'],
  },
  {
    by: 'thiago',
    flair: 'ideias-app',
    ago: 90,
    title: 'Dava pra ter o cardápio do café da manhã no app?',
    body: 'Em Joinville tem café da manhã pros isentos e seria ótimo ver junto com o almoço.',
    voters: ['bia', 'pedro'],
    comments: [
      { by: 'julia', ago: 85, body: 'Apoio! E notificação quando o cardápio da semana sair.' },
    ],
  },
  {
    by: 'lucas',
    flair: 'geral',
    ago: 120,
    image: 'geral-por-do-sol',
    title: 'Pôr do sol de ontem visto do CFH',
    body: 'Fiquei até mais tarde no lab e valeu a pena.',
    voters: ['ana', 'carol', 'bia', 'julia', 'mariana', 'rafa'],
    comments: [{ by: 'carol', ago: 110, body: 'Que foto linda!' }],
  },
  {
    by: 'rafa',
    flair: 'duvidas',
    ago: 150,
    title: 'Como faço pra trancar uma disciplina depois do prazo?',
    body: 'Perdi o prazo do CAGR por causa de um problema de saúde. Tenho atestado. Alguém já passou por isso?',
    comments: [
      {
        by: 'carol',
        ago: 140,
        body: 'Vai na coordenação do curso com o atestado, eles abrem um processo.',
      },
    ],
  },
];

// ---------- salas das matérias ----------

/** Conteúdo genérico de sala; `{name}` vira o nome da matéria. */
const SUBJECT_POSTS: SeedPost[] = [
  {
    by: 'carol',
    flair: 'materiais',
    ago: 4,
    images: ['materiais-resumo', 'materiais-resumo-2', 'materiais-resumo-3', 'materiais-resumo-4'],
    pdf: 'Resumo da aula.pdf',
    title: 'Resumo da última aula',
    body: 'Fiz um resumo à mão da aula de {name}. Qualquer erro me avisa que eu corrijo.',
    voters: ['lucas', 'ana', 'thiago'],
    comments: [
      { by: 'lucas', ago: 3, body: 'Salvou minha semana, valeu!' },
      {
        by: 'thiago',
        ago: 2,
        body: 'A parte do final tá meio cortada na foto, consegue mandar de novo?',
        replies: [{ by: 'carol', ago: 1, body: 'Mando hoje à noite.' }],
      },
    ],
  },
  {
    by: 'lucas',
    flair: 'duvidas',
    ago: 14,
    title: 'Alguém entendeu o exercício 4 da lista?',
    body: 'Travei na parte b. Tentei do jeito que o professor fez no quadro e não fecha.',
    voters: ['rafa'],
    comments: [
      {
        by: 'ana',
        ago: 12,
        body: 'Tenta separar em dois casos, aí a parte b sai direto. Tem uma explicação boa em https://pt.khanacademy.org/math',
      },
      { by: 'bia', ago: 10, body: 'Tive a mesma dúvida, vou na monitoria quinta.' },
    ],
  },
  {
    by: 'ana',
    flair: 'avisos',
    ago: 26,
    onlyGroup: true,
    title: 'Aula de quinta vai ser no laboratório',
    body: 'O professor avisou no Moodle: quinta a aula é no lab, tragam notebook se tiverem. https://moodle.ufsc.br',
    voters: ['lucas', 'rafa', 'thiago', 'julia'],
  },
  {
    by: 'rafa',
    flair: 'provas',
    ago: 50,
    title: 'Como foi a P1 de vocês?',
    body: 'Achei a questão 3 bem diferente da lista. Alguém sabe quando sai a nota?',
    comments: [
      { by: 'julia', ago: 48, body: 'Ele disse que até semana que vem.' },
      {
        by: 'pedro',
        ago: 47,
        body: 'A 3 era parecida com o exemplo do slide 42, que tá no moodle.ufsc.br',
      },
    ],
  },
  {
    by: 'thiago',
    flair: 'geral',
    ago: 80,
    title: 'Grupo de estudos na BU sábado?',
    body: 'Pensando em fazer um grupo pra revisar antes da P2. Quem topa?',
    voters: ['carol', 'bia'],
  },
];

const IMAGE_SLUGS = [
  'achados-garrafa',
  'moradia-quarto',
  'ru-fila',
  'extensao-robotica',
  'geral-por-do-sol',
  'materiais-resumo',
  'achados-garrafa-2',
  'achados-garrafa-3',
  'materiais-resumo-2',
  'materiais-resumo-3',
  'materiais-resumo-4',
];

/** PDF mínimo e válido (uma página com texto) para testar anexos sem baixar nada. */
function samplePdf() {
  const text = 'Resumo de teste do Nossa UFSC';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${44 + text.length} >>\nstream\nBT /F1 24 Tf 72 760 Td (${text}) Tj ET\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Blob([pdf], { type: 'application/pdf' });
}

// ---------- action: baixa imagens e grava ----------

type SeedResult = {
  users: number;
  subjects: number;
  posts: number;
  comments: number;
  votes: number;
};

export const seed = internalAction({
  args: { campus: campusValidator, semester: v.optional(v.number()) },
  handler: async (ctx, args): Promise<SeedResult> => {
    assertDev();
    const semester = args.semester ?? DEMO_ROOM_SEMESTER;

    const store = async (url: string) => {
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok) throw new Error(`imagem ${url} -> HTTP ${res.status}`);
      return await ctx.storage.store(await res.blob());
    };

    const avatars: Record<string, Id<'_storage'>> = {};
    const avatarThumbs: Record<string, Id<'_storage'>> = {};
    for (const p of PEOPLE) {
      if (p.photo) {
        avatars[p.key] = await store(`https://i.pravatar.cc/256?img=${p.photo}`);
        avatarThumbs[p.key] = await store(`https://i.pravatar.cc/144?img=${p.photo}`);
      }
    }
    const images: Record<string, Id<'_storage'>> = {};
    const thumbs: Record<string, Id<'_storage'>> = {};
    for (const slug of IMAGE_SLUGS) {
      images[slug] = await store(`https://picsum.photos/seed/nossa-ufsc-${slug}/1200/900`);
      // Mesma foto em tamanho de miniatura (o app gera a dele com THUMB_SIDE no lado menor).
      thumbs[slug] = await store(`https://picsum.photos/seed/nossa-ufsc-${slug}/256/192`);
    }

    const pdf = await ctx.storage.store(samplePdf());

    // Prévia dos links dos posts, pelo mesmo caminho da publicação de verdade.
    const previews: { href: string; preview: LinkPreview }[] = [];
    // Corpos pelo mesmo caminho da publicação (a leitura com md4c só roda em action).
    const bodies: { markdown: string; previewText: string; firstLink: string | null }[] = [];
    for (const post of [...GENERAL_POSTS, ...SUBJECT_POSTS]) {
      const prepared = await prepareMarkdown(post.body);
      bodies.push({
        markdown: prepared.markdown,
        previewText: prepared.previewText,
        firstLink: prepared.links[0]?.href ?? null,
      });
    }

    for (const { firstLink: href } of bodies) {
      if (!href || previews.some((p) => p.href === href)) continue;
      const { preview } = await inspectLinks([href], { withPreview: true });
      if (preview) previews.push({ href, preview });
    }

    return await ctx.runMutation(internal.devSeed.insertAll, {
      campus: args.campus,
      semester,
      avatars,
      avatarThumbs,
      images,
      thumbs,
      previews,
      pdf,
      bodies,
    });
  },
});

export const insertAll = internalMutation({
  args: {
    campus: campusValidator,
    semester: v.number(),
    avatars: v.record(v.string(), v.id('_storage')),
    avatarThumbs: v.record(v.string(), v.id('_storage')),
    images: v.record(v.string(), v.id('_storage')),
    thumbs: v.record(v.string(), v.id('_storage')),
    previews: v.array(v.object({ href: v.string(), preview: linkPreviewValidator })),
    pdf: v.id('_storage'),
    /** Na ordem de GENERAL_POSTS e depois SUBJECT_POSTS. */
    bodies: v.array(
      v.object({
        markdown: v.string(),
        previewText: v.string(),
        firstLink: v.union(v.string(), v.null()),
      })
    ),
  },
  handler: async (ctx, args) => {
    assertDev();
    const now = Date.now();

    const existing = await ctx.db
      .query('users')
      .withIndex('by_enrollment', (q) =>
        q.gte('enrollmentNumber', SEED_PREFIX).lt('enrollmentNumber', `${SEED_PREFIX}~`)
      )
      .first();
    if (existing) throw new Error('Já existe seed. Rode devSeed:unseed antes.');

    // Matérias do semestre que já têm aluno matriculado (ou a grade demo como fallback).
    const realEnrollments = (await ctx.db.query('enrollments').collect()).filter(
      (e) => e.semester === args.semester
    );
    const subjects = new Map<string, { name: string; classGroup: string }>();
    for (const e of realEnrollments) {
      if (!subjects.has(e.subjectCode))
        subjects.set(e.subjectCode, { name: e.subjectName, classGroup: e.classGroup });
    }
    if (subjects.size === 0 && args.semester === DEMO_ROOM_SEMESTER) {
      for (const s of DEMO_REVIEWER_SUBJECTS) {
        subjects.set(s.code, { name: s.name, classGroup: s.classGroup });
      }
    }

    // Alunos
    const users: Record<string, Id<'users'>> = {};
    for (const [i, p] of PEOPLE.entries()) {
      const id = await ctx.db.insert('users', {
        enrollmentNumber: `${SEED_PREFIX}${String(i + 1).padStart(4, '0')}`,
        fullName: p.name,
        displayName: p.displayName ?? p.name.split(' ').slice(0, 2).join(' '),
        avatarStorageId: args.avatars[p.key],
        avatarThumbStorageId: args.avatarThumbs[p.key],
        bio: p.bio,
        course: p.course,
        campus: args.campus,
        socialLinks: p.instagram ? { instagram: p.instagram } : undefined,
        privacy: { showSocials: true, showInClassmates: true },
        badges: p.badges ?? [],
        acceptedGuidelinesAt: now,
        profileCompletedAt: now,
        createdAt: now - 30 * DAY,
        updatedAt: now,
      });
      users[p.key] = id;
      if (args.avatars[p.key]) {
        await ctx.db.insert('uploads', {
          storageId: args.avatars[p.key],
          ownerId: id,
          kind: 'avatar',
          createdAt: now,
        });
        await ctx.db.insert('uploads', {
          storageId: args.avatarThumbs[p.key],
          ownerId: id,
          kind: 'avatarThumb',
          createdAt: now,
        });
      }
    }

    // Colegas de turma: 6 alunos em cada matéria (metade na mesma turma do revisor).
    const keys = PEOPLE.map((p) => p.key);
    let s = 0;
    for (const [code, subject] of subjects) {
      for (let k = 0; k < 6; k++) {
        const key = keys[(s + k) % keys.length];
        await ctx.db.insert('enrollments', {
          userId: users[key],
          semester: args.semester,
          subjectCode: code,
          subjectName: subject.name,
          classGroup:
            k % 2 === 0 ? subject.classGroup : `${subject.classGroup.replace(/[A-Z]$/, '')}C`,
          campus: args.campus,
          updatedAt: now,
        });
      }
      s += 3;
    }

    let posts = 0;
    let comments = 0;
    let votes = 0;

    const insertComments = async (
      postId: Id<'posts'>,
      list: SeedComment[],
      parent?: Id<'comments'>
    ) => {
      for (const c of list) {
        const createdAt = now - c.ago * HOUR;
        const id = await ctx.db.insert('comments', {
          postId,
          parentCommentId: parent,
          authorId: users[c.by],
          body: c.body,
          upvotesCount: 0,
          status: 'active',
          createdAt,
          updatedAt: createdAt,
        });
        comments++;
        if (c.replies) await insertComments(postId, c.replies, id);
      }
    };

    const countComments = (list: SeedComment[] = []): number =>
      list.reduce((n, c) => n + 1 + countComments(c.replies), 0);

    const insertPost = async (
      p: SeedPost,
      extra: {
        scope: 'general' | 'subject';
        subjectCode?: string;
        classGroup?: string;
        name?: string;
      }
    ) => {
      const createdAt = now - p.ago * HOUR;
      const voters = p.voters ?? [];
      const commentsCount = countComments(p.comments);
      const imageStorageId = p.image ? args.images[p.image] : undefined;
      const seeded = args.bodies[[...GENERAL_POSTS, ...SUBJECT_POSTS].indexOf(p)];
      // `{name}` sai escapado no canônico (as chaves são pontuação).
      const body = extra.name
        ? seeded.markdown.replace('\\{name\\}', () => escapeForMarkdown(extra.name!))
        : seeded.markdown;
      const previewText = extra.name
        ? seeded.previewText.replace('{name}', extra.name)
        : seeded.previewText;

      // Anexos novos: várias imagens e, nas salas, o PDF de teste.
      const attachments: NonNullable<Doc<'posts'>['attachments']> = [];
      const pending: { storageId: Id<'_storage'>; kind: 'post' | 'postThumb' | 'postFile' }[] = [];
      for (const slug of p.images ?? []) {
        const file = await ctx.db.system.get(args.images[slug]);
        if (!file) continue;
        const thumbStorageId = attachments.length === 0 ? args.thumbs[slug] : undefined;
        attachments.push({
          storageId: file._id,
          kind: 'image',
          contentType: file.contentType ?? 'image/jpeg',
          size: file.size,
          ...(thumbStorageId ? { thumbStorageId } : {}),
        });
        pending.push({ storageId: file._id, kind: 'post' });
        if (thumbStorageId) pending.push({ storageId: thumbStorageId, kind: 'postThumb' });
      }
      if (p.pdf && extra.scope === 'subject') {
        const file = await ctx.db.system.get(args.pdf);
        if (file) {
          attachments.push({
            storageId: file._id,
            kind: 'file',
            name: p.pdf,
            contentType: 'application/pdf',
            size: file.size,
          });
          pending.push({ storageId: file._id, kind: 'postFile' });
        }
      }
      if (imageStorageId) pending.push({ storageId: imageStorageId, kind: 'post' });

      const postId = await ctx.db.insert('posts', {
        scope: extra.scope,
        campus: args.campus,
        subjectCode: extra.subjectCode,
        semester: extra.scope === 'subject' ? args.semester : undefined,
        classGroup: extra.classGroup,
        flair: p.flair,
        authorId: users[p.by],
        title: p.title,
        body,
        bodyFormat: 'markdown',
        bodyText: previewText,
        imageStorageId,
        ...(attachments.length > 0 ? { attachments } : {}),
        linkPreview: args.previews.find((l) => l.href === seeded.firstLink)?.preview,
        upvotesCount: voters.length,
        commentsCount,
        hotScore: computeHotScore(voters.length, commentsCount, createdAt),
        status: 'active',
        createdAt,
        updatedAt: createdAt,
      });
      posts++;
      // O mesmo arquivo pode ir em vários posts (salas); registra uma vez só.
      for (const { storageId, kind } of pending) {
        const claimed = await ctx.db
          .query('uploads')
          .withIndex('by_storage', (q) => q.eq('storageId', storageId))
          .unique();
        if (!claimed)
          await ctx.db.insert('uploads', { storageId, ownerId: users[p.by], kind, createdAt: now });
      }
      for (const voter of voters) {
        await ctx.db.insert('votes', {
          userId: users[voter],
          targetType: 'post',
          targetId: postId,
          value: 1,
          createdAt: now,
        });
        votes++;
      }
      if (p.comments) await insertComments(postId, p.comments);
    };

    for (const p of GENERAL_POSTS) await insertPost(p, { scope: 'general' });

    // Salas: as 3 primeiras matérias ganham o conjunto completo; as outras, 2 posts.
    let i = 0;
    for (const [code, subject] of subjects) {
      const list = i < 3 ? SUBJECT_POSTS : SUBJECT_POSTS.slice(0, 2);
      for (const p of list) {
        await insertPost(p, {
          scope: 'subject',
          subjectCode: code,
          classGroup: p.onlyGroup ? subject.classGroup : undefined,
          name: subject.name,
        });
      }

      // Prazos compartilhados: uma prova e uma entrega nas próximas semanas.
      for (const [d, deadline] of [
        { title: `P2 de ${subject.name}`, type: 'exam' as const, days: 9 + i },
        { title: 'Entrega da lista 5', type: 'assignment' as const, days: 4 + i },
      ].entries()) {
        const date = new Date(now + deadline.days * DAY).toISOString().slice(0, 10);
        const creator = users[keys[(i + d) % keys.length]];
        const id = await ctx.db.insert('sharedDeadlines', {
          subjectCode: code,
          semester: args.semester,
          classGroup: subject.classGroup,
          title: deadline.title,
          type: deadline.type,
          date,
          description: d === 0 ? 'Conteúdo: tudo depois da P1.' : undefined,
          createdBy: creator,
          confirmationsCount: 2,
          status: 'active',
          createdAt: now - (d + 1) * DAY,
        });
        for (const k of [1, 2]) {
          await ctx.db.insert('sharedDeadlineConfirmations', {
            deadlineId: id,
            userId: users[keys[(i + d + k) % keys.length]],
            createdAt: now,
          });
        }
      }
      i++;
    }

    return { users: PEOPLE.length, subjects: subjects.size, posts, comments, votes };
  },
});

// ---------- limpeza ----------

export const unseed = internalMutation({
  args: {},
  handler: async (ctx) => {
    assertDev();
    const users = await ctx.db
      .query('users')
      .withIndex('by_enrollment', (q) =>
        q.gte('enrollmentNumber', SEED_PREFIX).lt('enrollmentNumber', `${SEED_PREFIX}~`)
      )
      .collect();
    const ids = new Set<string>(users.map((u) => u._id));
    const removed: Record<string, number> = {};
    const drop = async (table: string, id: Id<any>) => {
      await ctx.db.delete(id);
      removed[table] = (removed[table] ?? 0) + 1;
    };

    for (const user of users) {
      const posts = await ctx.db
        .query('posts')
        .withIndex('by_author', (q) => q.eq('authorId', user._id))
        .collect();
      for (const post of posts) {
        // Comentários e votos de QUALQUER pessoa nos posts falsos somem junto.
        for (const c of await ctx.db
          .query('comments')
          .withIndex('by_post_created', (q) => q.eq('postId', post._id))
          .collect()) {
          for (const vote of await ctx.db
            .query('votes')
            .withIndex('by_target', (q) => q.eq('targetType', 'comment').eq('targetId', c._id))
            .collect())
            await drop('votes', vote._id);
          await drop('comments', c._id);
        }
        for (const vote of await ctx.db
          .query('votes')
          .withIndex('by_target', (q) => q.eq('targetType', 'post').eq('targetId', post._id))
          .collect())
          await drop('votes', vote._id);
        for (const saved of await ctx.db
          .query('savedPosts')
          .withIndex('by_post', (q) => q.eq('postId', post._id))
          .collect())
          await drop('savedPosts', saved._id);
        for (const r of await ctx.db
          .query('reports')
          .withIndex('by_target', (q) => q.eq('targetType', 'post').eq('targetId', post._id))
          .collect())
          await drop('reports', r._id);
        await drop('posts', post._id);
      }
      for (const c of await ctx.db
        .query('comments')
        .withIndex('by_author', (q) => q.eq('authorId', user._id))
        .collect())
        await drop('comments', c._id);
      for (const e of await ctx.db
        .query('enrollments')
        .withIndex('by_user_semester', (q) => q.eq('userId', user._id))
        .collect())
        await drop('enrollments', e._id);
      for (const d of await ctx.db
        .query('sharedDeadlines')
        .withIndex('by_creator', (q) => q.eq('createdBy', user._id))
        .collect()) {
        for (const conf of await ctx.db
          .query('sharedDeadlineConfirmations')
          .filter((q) => q.eq(q.field('deadlineId'), d._id))
          .collect())
          await drop('sharedDeadlineConfirmations', conf._id);
        await drop('sharedDeadlines', d._id);
      }
      for (const conf of await ctx.db
        .query('sharedDeadlineConfirmations')
        .withIndex('by_user', (q) => q.eq('userId', user._id))
        .collect())
        await drop('sharedDeadlineConfirmations', conf._id);
      for (const vote of await ctx.db
        .query('votes')
        .filter((q) => q.eq(q.field('userId'), user._id))
        .collect())
        await drop('votes', vote._id);
      for (const r of await ctx.db
        .query('reports')
        .filter((q) => q.eq(q.field('targetType'), 'user'))
        .collect()) {
        if (ids.has(r.targetId)) await drop('reports', r._id);
      }
      for (const b of await ctx.db
        .query('blocks')
        .filter((q) => q.eq(q.field('blockedUserId'), user._id))
        .collect())
        await drop('blocks', b._id);
      for (const up of await ctx.db
        .query('uploads')
        .withIndex('by_owner', (q) => q.eq('ownerId', user._id))
        .collect()) {
        await ctx.storage.delete(up.storageId).catch(() => {});
        await drop('uploads', up._id);
      }
      await drop('users', user._id);
    }
    return removed;
  },
});

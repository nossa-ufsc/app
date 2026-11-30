import { ConvexError } from 'convex/values';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';

type DbCtx = QueryCtx | MutationCtx;

/** Categorias do fórum geral do campus. */
export const GENERAL_FLAIRS = [
  'duvidas',
  'ru-campus',
  'achados',
  'moradia',
  'caronas',
  'estagios',
  'extensao',
  'ideias-app',
  'geral',
] as const;

/** Categorias das salas de matéria. */
export const SUBJECT_FLAIRS = ['duvidas', 'materiais', 'provas', 'avisos', 'geral'] as const;

export const LIMITS = {
  titleMin: 3,
  titleMax: 140,
  bodyMax: 4000,
  commentMax: 2000,
  /** Tamanho do texto do post nas listas (o corpo inteiro só no detalhe). */
  previewMax: 280,
  deadlineTitleMin: 3,
  deadlineTitleMax: 80,
  deadlineDescriptionMax: 500,
  reportDetailsMax: 1000,
  /** Maior página aceita em qualquer query paginada. */
  pageSizeMax: 30,
  /** Máximo de pessoas bloqueadas por conta (mantém as listas rápidas). */
  maxBlockedUsers: 500,
  /** Denúncias de pessoas diferentes que ocultam o conteúdo automaticamente... */
  reportsToHide: 4,
  /** ...ou esta fração dos votos, se for maior (post popular precisa de mais gente). */
  reportsToHideVoteRatio: 0.2,
  /** Contas mais novas que isso denunciam, mas a denúncia não conta para ocultar. */
  reporterMinAgeMs: 3 * 24 * 60 * 60 * 1000,
} as const;

/** Limita o tamanho da página pedida pelo cliente. */
export function clampPage<T extends { numItems: number }>(opts: T): T {
  return { ...opts, numItems: Math.max(1, Math.min(opts.numItems, LIMITS.pageSizeMax)) };
}

/** Denúncias válidas necessárias para ocultar um conteúdo com `upvotes` votos. */
export const reportsNeededToHide = (upvotes: number) =>
  Math.max(LIMITS.reportsToHide, Math.ceil(upvotes * LIMITS.reportsToHideVoteRatio));

/** Corta o texto no limite, sem quebrar no meio de uma palavra quando dá. */
export function truncate(text: string, max: number) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${space > max * 0.6 ? cut.slice(0, space) : cut}…`;
}

/** Erros com `code` para o app traduzir a mensagem. */
export const fail = (code: string, extra?: Record<string, unknown>): never => {
  throw new ConvexError({ code, ...extra });
};

const HOT_EPOCH_SECONDS = 1_767_225_600; // 2026-01-01

/** Ranking "em alta" no estilo Reddit: votos pesam em log, tempo pesa linear. */
export function computeHotScore(upvotes: number, comments: number, createdAt: number) {
  const score = upvotes + comments * 0.5;
  const order = Math.log10(Math.max(score, 1));
  return order + (createdAt / 1000 - HOT_EPOCH_SECONDS) / 45_000;
}

export type AuthorSummary = {
  _id: Id<'users'>;
  displayName: string;
  avatarUrl: string | null;
  course: string | null;
  verified: boolean;
};

/** Avatar para listas: a miniatura, ou a foto inteira em contas antigas. */
export async function listAvatarUrl(ctx: DbCtx, user: Doc<'users'>) {
  const thumb = user.avatarThumbStorageId && (await ctx.storage.getUrl(user.avatarThumbStorageId));
  if (thumb) return thumb;
  return user.avatarStorageId ? await ctx.storage.getUrl(user.avatarStorageId) : null;
}

/** Carrega autores com cache por requisição para listas. */
export function createAuthorLoader(ctx: DbCtx) {
  const cache = new Map<string, Promise<AuthorSummary | null>>();
  return (userId: Id<'users'>) => {
    let pending = cache.get(userId);
    if (!pending) {
      pending = (async () => {
        const user = await ctx.db.get(userId);
        if (!user) return null;
        return {
          _id: user._id,
          displayName: user.displayName,
          avatarUrl: await listAvatarUrl(ctx, user),
          course: user.course ?? null,
          verified: user.badges.includes('verified_ufsc'),
        };
      })();
      cache.set(userId, pending);
    }
    return pending;
  };
}

/** Bloqueio em qualquer sentido (quem eu bloqueei e quem me bloqueou), cada lado no mesmo teto. */
export async function getBlockedIds(ctx: DbCtx, viewerId: Id<'users'> | undefined) {
  if (!viewerId) return new Set<string>();
  const [mine, againstMe] = await Promise.all([
    ctx.db
      .query('blocks')
      .withIndex('by_pair', (q) => q.eq('blockerId', viewerId))
      .take(LIMITS.maxBlockedUsers),
    ctx.db
      .query('blocks')
      .withIndex('by_blocked', (q) => q.eq('blockedUserId', viewerId))
      .take(LIMITS.maxBlockedUsers),
  ]);
  return new Set<string>([
    ...mine.map((row) => row.blockedUserId),
    ...againstMe.map((row) => row.blockerId),
  ]);
}

export async function isBlockedEitherWay(ctx: DbCtx, a: Id<'users'>, b: Id<'users'>) {
  if (a === b) return false;
  const pair = (blocker: Id<'users'>, blocked: Id<'users'>) =>
    ctx.db
      .query('blocks')
      .withIndex('by_pair', (q) => q.eq('blockerId', blocker).eq('blockedUserId', blocked))
      .first();
  const [ab, ba] = await Promise.all([pair(a, b), pair(b, a)]);
  return Boolean(ab || ba);
}

/** `commentsCount` conta só comentários `active`; recalcula o hotScore junto. */
export async function adjustCommentsCount(ctx: MutationCtx, postId: Id<'posts'>, delta: number) {
  const post = await ctx.db.get(postId);
  if (!post) return;
  const commentsCount = Math.max(0, post.commentsCount + delta);
  await ctx.db.patch(post._id, {
    commentsCount,
    hotScore: computeHotScore(post.upvotesCount, commentsCount, post.createdAt),
  });
}

/**
 * Matrícula mais recente do aluno numa disciplina (define semestre e turma), ou a do
 * semestre pedido. Gravadas pelo servidor a partir do CAGR ou, na virada de semestre pelo
 * Moodle, de turmas validadas no catálogo (`courseCatalog.syncEnrollmentsFromCatalog`).
 */
export async function getEnrollment(
  ctx: DbCtx,
  userId: Id<'users'>,
  subjectCode: string,
  semester?: number
) {
  return await ctx.db
    .query('enrollments')
    .withIndex('by_user_subject_semester', (q) => {
      const bySubject = q.eq('userId', userId).eq('subjectCode', subjectCode.trim().toUpperCase());
      return semester === undefined ? bySubject : bySubject.eq('semester', semester);
    })
    .order('desc')
    .first();
}

export function assertCanPublish(user: Doc<'users'>) {
  if (!user.acceptedGuidelinesAt) fail('GUIDELINES_REQUIRED');
}

/**
 * Quem pode ver um post: fórum geral de qualquer campus (só leitura fora do próprio);
 * sala de matéria só de quem está matriculado nela naquele semestre.
 */
export async function canAccessPost(ctx: DbCtx, viewer: Doc<'users'>, post: Doc<'posts'>) {
  if (post.status !== 'active') return false;
  if (post.scope === 'general') return true;
  if (!post.subjectCode || post.semester === undefined) return false;
  return !!(await getEnrollment(ctx, viewer._id, post.subjectCode, post.semester));
}

/** Postar, comentar e votar no fórum geral: só no campus de vínculo (vem do CAGR). */
export function canParticipateInCampus(viewer: Doc<'users'>, campus: Doc<'posts'>['campus']) {
  return campus === 'all' || (!!viewer.campus && campus === viewer.campus);
}

/**
 * Carrega o post e garante acesso; `NOT_FOUND` em qualquer outro caso (não revela se existe).
 * `participate`: comentário ou voto, que no fórum geral exigem ser do campus do post.
 */
export async function requirePostAccess(
  ctx: DbCtx,
  viewer: Doc<'users'>,
  postId: Id<'posts'>,
  mode: 'read' | 'participate' = 'participate'
) {
  const post = await ctx.db.get(postId);
  if (!post || !(await canAccessPost(ctx, viewer, post))) return fail('NOT_FOUND');
  if (
    mode === 'participate' &&
    post.scope === 'general' &&
    !canParticipateInCampus(viewer, post.campus)
  )
    return fail('OTHER_CAMPUS');
  return post;
}

export async function hasVoted(
  ctx: DbCtx,
  viewerId: Id<'users'> | undefined,
  targetType: 'post' | 'comment',
  targetId: string
) {
  if (!viewerId) return false;
  const vote = await ctx.db
    .query('votes')
    .withIndex('by_user_target', (q) =>
      q.eq('userId', viewerId).eq('targetType', targetType).eq('targetId', targetId)
    )
    .unique();
  return !!vote;
}

import { paginationOptsValidator } from 'convex/server';
import { v } from 'convex/values';
import { action, internalMutation, mutation, query, type QueryCtx } from './_generated/server';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { getCurrentUser, requireCurrentUser } from './lib/auth';
import {
  adjustCommentsCount,
  assertCanPublish,
  canAccessPost,
  clampPage,
  createAuthorLoader,
  fail,
  getBlockedIds,
  hasVoted,
  isBlockedEitherWay,
  LIMITS,
  requirePostAccess,
} from './lib/community';
import { consumeModerationBudget, consumeRateLimit } from './lib/rateLimit';
import { moderateText, type ModerationResult } from './moderation';
import { extractLinks, LINK_LIMITS } from './lib/links';
import { inspectLinks } from './lib/linkSafety';
import { COMMENT_MILESTONES, notify, reachedMilestone } from './notifications';

/** Comentários carregados por post na query legada (mantida para retrocompatibilidade). */
const MAX_COMMENTS = 300;
/** Quantas respostas já vêm embutidas em cada comentário raiz na lista paginada. */
const REPLIES_PREVIEW = 3;
const emptyPage = { page: [], isDone: true, continueCursor: '' };

async function presentComment(
  ctx: QueryCtx,
  row: Doc<'comments'>,
  viewerId: Id<'users'>,
  loadAuthor: ReturnType<typeof createAuthorLoader>
) {
  const isDeleted = row.status === 'deleted';
  const [author, voted] = await Promise.all([
    isDeleted ? Promise.resolve(null) : loadAuthor(row.authorId),
    isDeleted ? Promise.resolve(false) : hasVoted(ctx, viewerId, 'comment', row._id),
  ]);
  return {
    _id: row._id,
    parentCommentId: row.parentCommentId ?? null,
    body: isDeleted ? null : row.body,
    upvotesCount: row.upvotesCount,
    createdAt: row.createdAt,
    author,
    isMine: row.authorId === viewerId,
    hasVoted: voted,
  };
}

/**
 * Comentários de um post em ordem cronológica (mantida para versões antigas do app;
 * as telas novas usam `listRootPaginated` + `listReplies`).
 */
export const listForPost = query({
  // String, não v.id: id inválido no link devolve lista vazia em vez de derrubar a tela.
  args: { postId: v.string() },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return [];
    const postId = ctx.db.normalizeId('posts', args.postId);
    const post = postId ? await ctx.db.get(postId) : null;
    if (!post || !(await canAccessPost(ctx, viewer, post))) return [];

    const blocked = await getBlockedIds(ctx, viewer._id);
    const loadAuthor = createAuthorLoader(ctx);

    const rows = await ctx.db
      .query('comments')
      .withIndex('by_post_created', (q) => q.eq('postId', post._id))
      .take(MAX_COMMENTS);

    const visible = rows.filter(
      (row) => row.status !== 'hidden_by_reports' && !blocked.has(row.authorId)
    );
    const hasReplies = new Set(visible.map((row) => row.parentCommentId).filter(Boolean));

    return Promise.all(
      visible
        // Comentário apagado só continua na lista se tiver respostas, como "[removido]".
        .filter((row) => row.status === 'active' || hasReplies.has(row._id))
        .map((row) => presentComment(ctx, row, viewer._id, loadAuthor))
    );
  },
});

/**
 * Comentários raiz paginados de um post, cada um já com as primeiras respostas embutidas
 * (`REPLIES_PREVIEW`). Cada página é uma subscription independente no Convex: votar ou
 * responder num comentário não re-executa o resto da thread.
 */
export const listRootPaginated = query({
  args: {
    postId: v.string(),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return emptyPage;
    const postId = ctx.db.normalizeId('posts', args.postId);
    const post = postId ? await ctx.db.get(postId) : null;
    if (!post || !(await canAccessPost(ctx, viewer, post))) return emptyPage;

    const result = await ctx.db
      .query('comments')
      .withIndex('by_post_parent_created', (q) =>
        q.eq('postId', post._id).eq('parentCommentId', undefined)
      )
      .order('asc')
      .paginate(clampPage(args.paginationOpts));

    const blocked = await getBlockedIds(ctx, viewer._id);
    const loadAuthor = createAuthorLoader(ctx);

    const page = (
      await Promise.all(
        result.page
          .filter((root) => root.status !== 'hidden_by_reports' && !blocked.has(root.authorId))
          .map(async (root) => {
            // Lê uma pequena margem para pular eventuais respostas apagadas/bloqueadas.
            const replyRows = await ctx.db
              .query('comments')
              .withIndex('by_post_parent_created', (q) =>
                q.eq('postId', post._id).eq('parentCommentId', root._id)
              )
              .order('asc')
              .take(REPLIES_PREVIEW + 8);

            const visibleReplies = replyRows.filter(
              (r) => r.status === 'active' && !blocked.has(r.authorId)
            );
            // Raiz apagada só continua visível se ainda tiver respostas.
            if (root.status !== 'active' && visibleReplies.length === 0) return null;

            const [presentedRoot, presentedReplies] = await Promise.all([
              presentComment(ctx, root, viewer._id, loadAuthor),
              Promise.all(
                visibleReplies
                  .slice(0, REPLIES_PREVIEW)
                  .map((reply) => presentComment(ctx, reply, viewer._id, loadAuthor))
              ),
            ]);

            return {
              ...presentedRoot,
              replies: presentedReplies,
              hasMoreReplies: visibleReplies.length > REPLIES_PREVIEW,
            };
          })
      )
    ).filter((item): item is NonNullable<typeof item> => item !== null);

    return { ...result, page };
  },
});

/** Respostas paginadas de um comentário raiz (carregadas sob demanda ao expandir). */
export const listReplies = query({
  args: {
    postId: v.string(),
    parentCommentId: v.id('comments'),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return emptyPage;
    const postId = ctx.db.normalizeId('posts', args.postId);
    const post = postId ? await ctx.db.get(postId) : null;
    if (!post || !(await canAccessPost(ctx, viewer, post))) return emptyPage;

    const result = await ctx.db
      .query('comments')
      .withIndex('by_post_parent_created', (q) =>
        q.eq('postId', post._id).eq('parentCommentId', args.parentCommentId)
      )
      .order('asc')
      .paginate(clampPage(args.paginationOpts));

    const blocked = await getBlockedIds(ctx, viewer._id);
    const loadAuthor = createAuthorLoader(ctx);
    const visible = result.page.filter(
      (reply) => reply.status === 'active' && !blocked.has(reply.authorId)
    );
    const page = await Promise.all(
      visible.map((reply) => presentComment(ctx, reply, viewer._id, loadAuthor))
    );
    return { ...result, page };
  },
});

/**
 * Carrega o comentário vindo de um push (`?comment=<id>`) com seu comentário raiz,
 * garantindo que o link funcione mesmo se o comentário estiver além da 1ª página.
 */
export const getFocusedThread = query({
  args: { postId: v.string(), commentId: v.string() },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return null;
    const postId = ctx.db.normalizeId('posts', args.postId);
    const commentId = ctx.db.normalizeId('comments', args.commentId);
    if (!postId || !commentId) return null;

    const [post, target] = await Promise.all([ctx.db.get(postId), ctx.db.get(commentId)]);
    if (
      !post ||
      !target ||
      target.postId !== post._id ||
      target.status !== 'active' ||
      !(await canAccessPost(ctx, viewer, post))
    ) {
      return null;
    }

    const blocked = await getBlockedIds(ctx, viewer._id);
    if (blocked.has(target.authorId)) return null;
    const loadAuthor = createAuthorLoader(ctx);

    const rootDoc = target.parentCommentId ? await ctx.db.get(target.parentCommentId) : target;
    if (!rootDoc || rootDoc.status === 'hidden_by_reports' || blocked.has(rootDoc.authorId)) {
      return null;
    }

    const [root, reply] = await Promise.all([
      presentComment(ctx, rootDoc, viewer._id, loadAuthor),
      target.parentCommentId
        ? presentComment(ctx, target, viewer._id, loadAuthor)
        : Promise.resolve(null),
    ]);

    return { root, reply };
  },
});

const createArgs = {
  postId: v.id('posts'),
  parentCommentId: v.optional(v.id('comments')),
  body: v.string(),
};

/** Valida, gasta as fichas de rate limit (antes da IA) e devolve o que gravar. */
export const beginCreate = internalMutation({
  args: createArgs,
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    assertCanPublish(user);

    const body = args.body.trim();
    if (!body || body.length > LIMITS.commentMax) fail('BODY_LENGTH');
    if (extractLinks(body).length > LINK_LIMITS.perComment) fail('TOO_MANY_LINKS');

    const post = await requirePostAccess(ctx, user, args.postId);
    // Bloqueio em qualquer sentido; `NOT_FOUND` para não revelar o bloqueio.
    if (await isBlockedEitherWay(ctx, user._id, post.authorId)) fail('NOT_FOUND');

    let parentCommentId: Id<'comments'> | undefined;
    if (args.parentCommentId) {
      const parent = await ctx.db.get(args.parentCommentId);
      if (!parent || parent.postId !== args.postId || parent.status === 'hidden_by_reports')
        fail('NOT_FOUND');
      // Achata no comentário raiz para manter no máximo 2 níveis.
      parentCommentId = parent!.parentCommentId ?? parent!._id;
      const root = parentCommentId === parent!._id ? parent : await ctx.db.get(parentCommentId);
      for (const authorId of new Set([parent!.authorId, root?.authorId])) {
        if (authorId && (await isBlockedEitherWay(ctx, user._id, authorId))) fail('NOT_FOUND');
      }
    }

    await consumeModerationBudget(ctx, user._id, 'comment');
    // `replyToId`: o comentário respondido de fato (antes de achatar), para avisar quem o escreveu.
    return { authorId: user._id, body, parentCommentId, replyToId: args.parentCommentId };
  },
});

export const insert = internalMutation({
  args: {
    postId: v.id('posts'),
    parentCommentId: v.optional(v.id('comments')),
    replyToId: v.optional(v.id('comments')),
    authorId: v.id('users'),
    body: v.string(),
  },
  handler: async (ctx, { replyToId, ...args }) => {
    const author = await ctx.db.get(args.authorId);
    if (!author || author.suspendedAt) {
      return fail(author?.suspendedAt ? 'ACCOUNT_SUSPENDED' : 'NOT_FOUND');
    }
    const post = await ctx.db.get(args.postId);
    if (
      !post ||
      !(await canAccessPost(ctx, author, post)) ||
      (await isBlockedEitherWay(ctx, author._id, post.authorId))
    ) {
      return fail('NOT_FOUND');
    }
    const now = Date.now();
    const commentId = await ctx.db.insert('comments', {
      ...args,
      upvotesCount: 0,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });
    await adjustCommentsCount(ctx, args.postId, 1);
    // Push: quem foi respondido e o autor do post (se for a mesma pessoa, só a resposta).
    const repliedTo = replyToId ? await ctx.db.get(replyToId) : null;
    if (repliedTo) {
      await notify(ctx, {
        recipientId: repliedTo.authorId,
        kind: 'comment_reply',
        targetKey: repliedTo._id,
        actorId: args.authorId,
        postId: post._id,
        commentId,
      });
    }
    if (post.authorId !== repliedTo?.authorId) {
      await notify(ctx, {
        recipientId: post.authorId,
        kind: 'post_comment',
        targetKey: post._id,
        actorId: args.authorId,
        postId: post._id,
        commentId,
      });
    }
    return commentId;
  },
});

export const create = action({
  args: createArgs,
  handler: async (
    ctx,
    args
  ): Promise<
    { ok: true; commentId: Id<'comments'> } | { ok: false; moderation: ModerationResult }
  > => {
    const prepared = await ctx.runMutation(internal.comments.beginCreate, args);
    // Links primeiro: sem prévia (comentário não mostra), mas com as regras e o Safe Browsing.
    const links = await inspectLinks(extractLinks(prepared.body));
    if (links.verdict) return { ok: false, moderation: { allowed: false, rule: links.verdict } };
    const verdict = await moderateText(prepared.body);
    if (!verdict.allowed) return { ok: false, moderation: verdict };

    const commentId = await ctx.runMutation(internal.comments.insert, {
      postId: args.postId,
      ...prepared,
    });
    return { ok: true, commentId };
  },
});

export const toggleVote = mutation({
  args: { commentId: v.id('comments') },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    await consumeRateLimit(ctx, 'vote', user._id);
    const comment = await ctx.db.get(args.commentId);
    if (!comment || comment.status !== 'active') return fail('NOT_FOUND');
    const post = await requirePostAccess(ctx, user, comment.postId);
    if (
      (await isBlockedEitherWay(ctx, user._id, comment.authorId)) ||
      (await isBlockedEitherWay(ctx, user._id, post.authorId))
    ) {
      return fail('NOT_FOUND');
    }

    const existing = await ctx.db
      .query('votes')
      .withIndex('by_user_target', (q) =>
        q.eq('userId', user._id).eq('targetType', 'comment').eq('targetId', args.commentId)
      )
      .unique();
    if (existing) {
      await ctx.db.delete(existing._id);
    } else {
      await ctx.db.insert('votes', {
        userId: user._id,
        targetType: 'comment',
        targetId: args.commentId,
        value: 1,
        createdAt: Date.now(),
      });
    }
    const upvotesCount = Math.max(0, comment!.upvotesCount + (existing ? -1 : 1));
    const milestone = existing
      ? null
      : reachedMilestone(COMMENT_MILESTONES, upvotesCount, comment!.lastNotifiedMilestone);
    await ctx.db.patch(args.commentId, {
      upvotesCount,
      ...(milestone ? { lastNotifiedMilestone: milestone } : {}),
    });
    if (milestone) {
      await notify(ctx, {
        recipientId: comment!.authorId,
        kind: 'comment_milestone',
        targetKey: `${args.commentId}:${milestone}`,
        postId: comment!.postId,
        commentId: args.commentId,
        milestone,
      });
    }
  },
});

export const remove = mutation({
  args: { commentId: v.id('comments') },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const comment = await ctx.db.get(args.commentId);
    if (!comment || comment.authorId !== user._id) fail('FORBIDDEN');
    if (comment!.status === 'deleted') return;

    // Apagar apaga o texto; a linha fica só como "[removido]" se tiver respostas.
    await ctx.db.patch(args.commentId, { status: 'deleted', body: '', updatedAt: Date.now() });
    // Oculto por denúncia já tinha saído do contador.
    if (comment!.status === 'active') await adjustCommentsCount(ctx, comment!.postId, -1);
  },
});

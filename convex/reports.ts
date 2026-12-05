import { v } from 'convex/values';
import { mutation, type MutationCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { requireCurrentUser } from './lib/auth';
import {
  adjustCommentsCount,
  canAccessPost,
  fail,
  getEnrollment,
  isBlockedEitherWay,
  LIMITS,
  reportsNeededToHide,
} from './lib/community';
import { consumeRateLimit } from './lib/rateLimit';
import { notify } from './notifications';
import { inSameClass } from './gradeSchemes';

export const reportReasonValidator = v.union(
  v.literal('harassment'),
  v.literal('sexual'),
  v.literal('political'),
  v.literal('spam'),
  v.literal('other')
);

type ReportableType = 'post' | 'comment' | 'deadline' | 'gradeScheme';

/** Carrega o alvo só se quem denuncia consegue vê-lo; senão `NOT_FOUND`. */
async function loadVisibleTarget(
  ctx: MutationCtx,
  viewer: Doc<'users'>,
  targetType: ReportableType,
  targetId: string
) {
  if (targetType === 'post') {
    const id = ctx.db.normalizeId('posts', targetId);
    const post = id ? await ctx.db.get(id) : null;
    if (!post || !(await canAccessPost(ctx, viewer, post))) return fail('NOT_FOUND');
    return { doc: post, authorId: post.authorId, votes: post.upvotesCount };
  }
  if (targetType === 'comment') {
    const id = ctx.db.normalizeId('comments', targetId);
    const comment = id ? await ctx.db.get(id) : null;
    const post = comment ? await ctx.db.get(comment.postId) : null;
    if (
      !comment ||
      comment.status !== 'active' ||
      !post ||
      !(await canAccessPost(ctx, viewer, post))
    )
      return fail('NOT_FOUND');
    return { doc: comment, authorId: comment.authorId, votes: comment.upvotesCount };
  }
  if (targetType === 'gradeScheme') {
    const id = ctx.db.normalizeId('gradeSchemes', targetId);
    const scheme = id ? await ctx.db.get(id) : null;
    // Só quem é da mesma turma, no semestre atual, vê a sugestão; então só essa pessoa denuncia.
    if (!scheme || scheme.status !== 'active' || !(await inSameClass(ctx, viewer._id, scheme)))
      return fail('NOT_FOUND');
    return { doc: scheme, authorId: scheme.createdBy, votes: scheme.adoptionsCount };
  }
  const id = ctx.db.normalizeId('sharedDeadlines', targetId);
  const deadline = id ? await ctx.db.get(id) : null;
  const enrollment = deadline
    ? await getEnrollment(ctx, viewer._id, deadline.subjectCode, deadline.semester)
    : null;
  if (
    !deadline ||
    deadline.status !== 'active' ||
    !enrollment ||
    (deadline.classGroup && deadline.classGroup !== enrollment.classGroup) ||
    (await isBlockedEitherWay(ctx, viewer._id, deadline.createdBy))
  )
    return fail('NOT_FOUND');
  return { doc: deadline, authorId: deadline.createdBy, votes: deadline.confirmationsCount };
}

/** Denúncias de contas novas e da conta demo ficam registradas, mas não ocultam nada. */
const reportCounts = (reporter: Doc<'users'>) =>
  !reporter.isReviewerDemo && Date.now() - reporter.createdAt >= LIMITS.reporterMinAgeMs;

/**
 * Denúncia de post, comentário ou data compartilhada. Cada pessoa denuncia uma vez; o
 * conteúdo some sozinho quando as denúncias válidas chegam a `reportsNeededToHide`
 * (requisito de UGC das lojas). A moderação revisa e restaura pela rota /admin/moderation.
 */
export const reportContent = mutation({
  args: {
    targetType: v.union(
      v.literal('post'),
      v.literal('comment'),
      v.literal('deadline'),
      v.literal('gradeScheme')
    ),
    targetId: v.string(),
    reason: reportReasonValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const target = await loadVisibleTarget(ctx, user, args.targetType, args.targetId);
    if (target.authorId === user._id) fail('FORBIDDEN');

    const existing = await ctx.db
      .query('reports')
      .withIndex('by_reporter_target', (q) =>
        q.eq('reporterId', user._id).eq('targetType', args.targetType).eq('targetId', args.targetId)
      )
      .unique();
    if (existing) return { alreadyReported: true, hidden: false };

    await consumeRateLimit(ctx, 'report', user._id);
    await ctx.db.insert('reports', {
      reporterId: user._id,
      targetType: args.targetType,
      targetId: args.targetId,
      reason: args.reason,
      countsTowardHide: reportCounts(user),
      // Post editado depois da denúncia: a versão denunciada continua no histórico.
      ...(args.targetType === 'post'
        ? { targetRevision: (target.doc as Doc<'posts'>).revision ?? 1 }
        : {}),
      createdAt: Date.now(),
    });

    const needed = reportsNeededToHide(target.votes);
    const valid = (
      await ctx.db
        .query('reports')
        .withIndex('by_target', (q) =>
          q.eq('targetType', args.targetType).eq('targetId', args.targetId)
        )
        .take(Math.max(needed * 3, 100))
    ).filter((report) => report.countsTowardHide !== false && !report.dismissedAt).length;

    const hidden = valid >= needed;
    if (hidden) {
      if (args.targetType === 'deadline') {
        await ctx.db.patch(target.doc._id as Id<'sharedDeadlines'>, {
          status: 'hidden_by_reports' as const,
        });
      } else {
        // `updatedAt` põe o conteúdo no topo da fila da moderação (`admin.listHidden`).
        await ctx.db.patch(target.doc._id as Id<'posts'> | Id<'comments'> | Id<'gradeSchemes'>, {
          status: 'hidden_by_reports' as const,
          updatedAt: Date.now(),
        });
      }
      // Comentário oculto sai do contador do post (volta se a moderação restaurar).
      if (args.targetType === 'comment') {
        await adjustCommentsCount(ctx, (target.doc as Doc<'comments'>).postId, -1);
      }
      // Avisa o autor (anônimo: não diz quem denunciou). Sugestão de pesos é anônima e
      // não tem aviso próprio: some da lista e a moderação revisa.
      if (args.targetType !== 'gradeScheme')
        await notify(ctx, {
          recipientId: target.authorId,
          kind: 'content_hidden',
          targetKey: `${args.targetType}:${args.targetId}`,
          ...(args.targetType === 'post' ? { postId: target.doc._id as Id<'posts'> } : {}),
          ...(args.targetType === 'comment'
            ? {
                commentId: target.doc._id as Id<'comments'>,
                postId: (target.doc as Doc<'comments'>).postId,
              }
            : {}),
          ...(args.targetType === 'deadline'
            ? { deadlineId: target.doc._id as Id<'sharedDeadlines'> }
            : {}),
        });
    }
    return { alreadyReported: false, hidden };
  },
});

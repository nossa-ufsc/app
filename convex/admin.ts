import { v } from 'convex/values';
import { internalMutation, internalQuery, type QueryCtx } from './_generated/server';
import type { Doc } from './_generated/dataModel';
import { revokeAllSessions } from './authInternal';
import { adjustCommentsCount } from './lib/community';
import { removeAttendee } from './lib/attendance';
import { postStorageIds, releaseUpload } from './lib/uploads';
import { retireOwnActive } from './gradeSchemes';

/**
 * Moderação humana da comunidade, pela rota POST /admin/moderation (ADMIN_API_KEY).
 * A ocultação por denúncias é automática; aqui se revisa o que sumiu, restaura o que
 * foi denunciado à toa e suspende quem abusa.
 */

const targetTypeValidator = v.union(
  v.literal('post'),
  v.literal('comment'),
  v.literal('deadline'),
  v.literal('gradeScheme')
);
type TargetType = 'post' | 'comment' | 'deadline' | 'gradeScheme';

const TABLE = {
  post: 'posts',
  comment: 'comments',
  deadline: 'sharedDeadlines',
  gradeScheme: 'gradeSchemes',
} as const;

async function reportsFor(ctx: QueryCtx, targetType: TargetType | 'user', targetId: string) {
  const rows = await ctx.db
    .query('reports')
    .withIndex('by_target', (q) => q.eq('targetType', targetType).eq('targetId', targetId))
    .take(200);
  return rows.map((row) => ({
    reason: row.reason,
    details: row.details ?? null,
    counts: row.countsTowardHide !== false && !row.dismissedAt,
    reporterId: row.reporterId,
    targetRevision: row.targetRevision ?? null,
    createdAt: new Date(row.createdAt).toISOString(),
  }));
}

/** Conteúdo oculto por denúncias, mais recente primeiro. */
export const listHidden = internalQuery({
  args: {},
  handler: async (ctx) => {
    const posts = await ctx.db
      .query('posts')
      .withIndex('by_status_updated', (q) => q.eq('status', 'hidden_by_reports'))
      .order('desc')
      .take(50);
    const comments = await ctx.db
      .query('comments')
      .withIndex('by_status_updated', (q) => q.eq('status', 'hidden_by_reports'))
      .order('desc')
      .take(50);
    const deadlines = await ctx.db
      .query('sharedDeadlines')
      .withIndex('by_status_created', (q) => q.eq('status', 'hidden_by_reports'))
      .order('desc')
      .take(50);
    const gradeSchemes = await ctx.db
      .query('gradeSchemes')
      .withIndex('by_status_updated', (q) => q.eq('status', 'hidden_by_reports'))
      .order('desc')
      .take(50);

    return {
      posts: await Promise.all(
        posts.map(async (post) => ({
          id: post._id,
          authorId: post.authorId,
          title: post.title,
          body: post.body,
          /** Versão atual; cada denúncia diz em qual versão foi feita (`targetRevision`). */
          revision: post.revision ?? 1,
          previousVersions: await ctx.db
            .query('postRevisions')
            .withIndex('by_post_created', (q) => q.eq('postId', post._id))
            .order('desc')
            .collect(),
          reports: await reportsFor(ctx, 'post', post._id),
        }))
      ),
      comments: await Promise.all(
        comments.map(async (comment) => ({
          id: comment._id,
          postId: comment.postId,
          authorId: comment.authorId,
          body: comment.body,
          reports: await reportsFor(ctx, 'comment', comment._id),
        }))
      ),
      deadlines: await Promise.all(
        deadlines.map(async (deadline) => ({
          id: deadline._id,
          createdBy: deadline.createdBy,
          subjectCode: deadline.subjectCode,
          title: deadline.title,
          description: deadline.description ?? null,
          reports: await reportsFor(ctx, 'deadline', deadline._id),
        }))
      ),
      gradeSchemes: await Promise.all(
        gradeSchemes.map(async (scheme) => ({
          id: scheme._id,
          createdBy: scheme.createdBy,
          subjectCode: scheme.subjectCode,
          items: scheme.items,
          reports: await reportsFor(ctx, 'gradeScheme', scheme._id),
        }))
      ),
    };
  },
});

/** Denúncias de perfis (bloquear/denunciar no perfil público). */
export const listUserReports = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query('reports')
      .withIndex('by_target', (q) => q.eq('targetType', 'user'))
      .order('desc')
      .take(100);
    return rows.map((row) => ({
      userId: row.targetId,
      reporterId: row.reporterId,
      reason: row.reason,
      details: row.details ?? null,
      createdAt: new Date(row.createdAt).toISOString(),
    }));
  },
});

/**
 * `restore`: volta a mostrar e descarta as denúncias (quem já denunciou não conta de novo).
 * Só vale para o que está oculto por denúncia: o que o autor apagou não volta.
 * `remove`: tira de vez (fica como apagado) e apaga os arquivos; o texto fica para a moderação.
 */
export const setContentStatus = internalMutation({
  args: {
    targetType: targetTypeValidator,
    ids: v.array(v.string()),
    action: v.union(v.literal('restore'), v.literal('remove')),
  },
  handler: async (ctx, args) => {
    const done: string[] = [];
    const skipped: string[] = [];
    for (const raw of args.ids) {
      const id = ctx.db.normalizeId(TABLE[args.targetType], raw);
      const doc = id ? await ctx.db.get(id) : null;
      const valid =
        doc &&
        (args.action === 'restore' ? doc.status === 'hidden_by_reports' : doc.status !== 'deleted');
      if (!doc || !valid) {
        skipped.push(raw);
        continue;
      }
      const now = Date.now();
      // Datas compartilhadas não têm `updatedAt`.
      const stamp = args.targetType === 'deadline' ? {} : { updatedAt: now };
      if (args.action === 'restore') {
        // Uma sugestão de pesos viva por pessoa por turma: a restaurada tira as outras do ar.
        if (args.targetType === 'gradeScheme') {
          const scheme = doc as Doc<'gradeSchemes'>;
          await retireOwnActive(ctx, scheme.createdBy, scheme, scheme._id);
        }
        await ctx.db.patch(doc._id, { status: 'active' as const, ...stamp });
        if (args.targetType === 'comment') {
          await adjustCommentsCount(ctx, (doc as Doc<'comments'>).postId, 1);
        }
        const reports = await ctx.db
          .query('reports')
          .withIndex('by_target', (q) => q.eq('targetType', args.targetType).eq('targetId', raw))
          .take(200);
        await Promise.all(
          reports
            .filter((report) => !report.dismissedAt)
            .map((report) => ctx.db.patch(report._id, { dismissedAt: now }))
        );
      } else {
        if (args.targetType === 'post') {
          const post = doc as Doc<'posts'>;
          await Promise.all(postStorageIds(post).map((storageId) => releaseUpload(ctx, storageId)));
          await ctx.db.patch(post._id, {
            status: 'deleted' as const,
            imageStorageId: undefined,
            attachments: undefined,
            updatedAt: now,
          });
        } else {
          await ctx.db.patch(doc._id, { status: 'deleted' as const, ...stamp });
        }
        // Oculto por denúncia já tinha saído do contador.
        if (args.targetType === 'comment' && doc.status === 'active') {
          await adjustCommentsCount(ctx, (doc as Doc<'comments'>).postId, -1);
        }
      }
      done.push(raw);
    }
    return { done, skipped };
  },
});

/** Suspende (ou reativa) uma conta: sem login, sem sessão, some das listas. */
export const setSuspended = internalMutation({
  args: { userId: v.string(), suspended: v.boolean() },
  handler: async (ctx, args) => {
    const userId = ctx.db.normalizeId('users', args.userId);
    const user = userId ? await ctx.db.get(userId) : null;
    if (!user) return { ok: false as const, error: 'usuário não encontrado' };
    await ctx.db.patch(user._id, {
      suspendedAt: args.suspended ? Date.now() : undefined,
      updatedAt: Date.now(),
    });
    if (args.suspended) {
      await revokeAllSessions(ctx, user._id);
      // Presenças não voltam se a conta for reativada.
      const attendance = await ctx.db
        .query('eventAttendees')
        .withIndex('by_user', (q) => q.eq('userId', user._id))
        .take(500);
      for (const row of attendance) await removeAttendee(ctx, row);
    }
    return { ok: true as const, displayName: user.displayName };
  },
});

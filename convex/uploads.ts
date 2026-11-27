import { v } from 'convex/values';
import { internalMutation, type MutationCtx } from './_generated/server';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { requireCurrentUser } from './lib/auth';
import { consumeRateLimit } from './lib/rateLimit';

const HOUR = 60 * 60 * 1000;
/** Tempo que um arquivo enviado tem para ser anexado antes de virar lixo. */
const ORPHAN_AFTER_MS = HOUR;
/** Janela do cron horário (com folga para execuções que falharem); a diária olha 2 dias. */
const ORPHAN_WINDOW_MS = 4 * HOUR;
export const ORPHAN_DEEP_WINDOW_MS = 48 * HOUR;
const ORPHANS_PER_PAGE = 200;

/** URL de upload para o app (imagem ou documento de post, avatar, evento), com rate limit por pessoa. */
export async function generateUploadUrl(ctx: MutationCtx) {
  const user = await requireCurrentUser(ctx);
  await consumeRateLimit(ctx, 'upload', user._id);
  return await ctx.storage.generateUploadUrl();
}

/**
 * Apaga arquivos enviados que nunca foram anexados a nada. Os limites da janela ficam
 * fixos desde a primeira página, para a paginação ficar estável.
 */
export const purgeOrphans = internalMutation({
  args: {
    windowMs: v.optional(v.number()),
    from: v.optional(v.number()),
    until: v.optional(v.number()),
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const until = args.until ?? now - ORPHAN_AFTER_MS;
    const from = args.from ?? until - (args.windowMs ?? ORPHAN_WINDOW_MS);
    const result = await ctx.db.system
      .query('_storage')
      .withIndex('by_creation_time', (q) => q.gte('_creationTime', from).lt('_creationTime', until))
      .paginate({ numItems: ORPHANS_PER_PAGE, cursor: args.cursor ?? null });

    let deleted = 0;
    for (const file of result.page) {
      const claimed = await ctx.db
        .query('uploads')
        .withIndex('by_storage', (q) => q.eq('storageId', file._id))
        .unique();
      if (!claimed) {
        await ctx.storage.delete(file._id);
        deleted += 1;
      }
    }
    if (!result.isDone) {
      await ctx.scheduler.runAfter(0, internal.uploads.purgeOrphans, {
        from,
        until,
        cursor: result.continueCursor,
      });
    }
    return { scanned: result.page.length, deleted, done: result.isDone };
  },
});

/** Apaga na hora arquivos recusados antes do vínculo; só mexe no que não tem dono. */
export const discardUnclaimed = internalMutation({
  args: { storageIds: v.array(v.id('_storage')) },
  handler: async (ctx, args) => {
    for (const storageId of new Set(args.storageIds)) {
      const claimed = await ctx.db
        .query('uploads')
        .withIndex('by_storage', (q) => q.eq('storageId', storageId))
        .unique();
      if (!claimed && (await ctx.db.system.get(storageId))) await ctx.storage.delete(storageId);
    }
  },
});

/**
 * Migração única: registra os arquivos que já estavam em uso antes da tabela `uploads`
 * existir (rode antes de ligar o cron: `npx convex run uploads:backfill`).
 */
export const backfill = internalMutation({
  args: {
    table: v.optional(v.union(v.literal('users'), v.literal('posts'), v.literal('events'))),
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const table = args.table ?? 'users';
    const page = await ctx.db.query(table).paginate({ numItems: 200, cursor: args.cursor ?? null });

    for (const doc of page.page) {
      const [storageId, ownerId, kind] =
        table === 'users'
          ? [(doc as Doc<'users'>).avatarStorageId, doc._id as Id<'users'>, 'avatar' as const]
          : table === 'posts'
            ? [
                (doc as Doc<'posts'>).imageStorageId,
                (doc as Doc<'posts'>).authorId,
                'post' as const,
              ]
            : [
                (doc as Doc<'events'>).imageStorageId,
                (doc as Doc<'events'>).createdByUserId,
                'event' as const,
              ];
      if (!storageId || !ownerId) continue;
      const exists = await ctx.db
        .query('uploads')
        .withIndex('by_storage', (q) => q.eq('storageId', storageId))
        .unique();
      if (!exists) {
        await ctx.db.insert('uploads', { storageId, ownerId, kind, createdAt: doc._creationTime });
      }
    }

    const next = page.isDone
      ? table === 'users'
        ? { table: 'posts' as const, cursor: null }
        : table === 'posts'
          ? { table: 'events' as const, cursor: null }
          : null
      : { table, cursor: page.continueCursor };
    if (next) await ctx.scheduler.runAfter(0, internal.uploads.backfill, next);
    return { table, processed: page.page.length, done: !next };
  },
});

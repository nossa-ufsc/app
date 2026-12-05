import { mutation, query } from './_generated/server';
import { v } from 'convex/values';
import { getCurrentUser, requireCurrentUser } from './lib/auth';
import { fail, LIMITS } from './lib/community';
import { consumeRateLimit } from './lib/rateLimit';

const USER_REPORT_REASONS = new Set([
  'community_guidelines',
  'harassment',
  'sexual',
  'political',
  'spam',
  'other',
]);

export const listBlockedIds = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];

    const rows = await ctx.db
      .query('blocks')
      .withIndex('by_pair', (q) => q.eq('blockerId', user._id))
      .take(LIMITS.maxBlockedUsers);

    return rows.map((row) => row.blockedUserId);
  },
});

export const isBlocked = query({
  args: { targetUserId: v.id('users') },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return false;

    const existing = await ctx.db
      .query('blocks')
      .withIndex('by_pair', (q) =>
        q.eq('blockerId', user._id).eq('blockedUserId', args.targetUserId)
      )
      .unique();

    return Boolean(existing);
  },
});

export const toggleBlock = mutation({
  args: { targetUserId: v.id('users') },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    if (user._id === args.targetUserId) {
      throw new Error('Você não pode bloquear a si mesmo.');
    }
    await consumeRateLimit(ctx, 'block', user._id);

    const existing = await ctx.db
      .query('blocks')
      .withIndex('by_pair', (q) =>
        q.eq('blockerId', user._id).eq('blockedUserId', args.targetUserId)
      )
      .unique();

    if (existing) {
      await ctx.db.delete(existing._id);
      return { blocked: false };
    }

    const existingCount = await ctx.db
      .query('blocks')
      .withIndex('by_pair', (q) => q.eq('blockerId', user._id))
      .take(LIMITS.maxBlockedUsers);
    if (existingCount.length >= LIMITS.maxBlockedUsers) {
      throw new Error('Limite de usuários bloqueados atingido.');
    }

    await ctx.db.insert('blocks', {
      blockerId: user._id,
      blockedUserId: args.targetUserId,
      createdAt: Date.now(),
    });
    return { blocked: true };
  },
});

export const reportUser = mutation({
  args: {
    targetUserId: v.id('users'),
    reason: v.string(),
    details: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    if (user._id === args.targetUserId) {
      throw new Error('Você não pode denunciar a si mesmo.');
    }
    const target = await ctx.db.get(args.targetUserId);
    if (!target || target.suspendedAt) return fail('NOT_FOUND');
    const normalizedReason = args.reason.trim().toLowerCase();
    const reason = USER_REPORT_REASONS.has(normalizedReason) ? normalizedReason : 'other';

    const existing = await ctx.db
      .query('reports')
      .withIndex('by_reporter_target', (q) =>
        q.eq('reporterId', user._id).eq('targetType', 'user').eq('targetId', args.targetUserId)
      )
      .unique();

    if (existing) {
      return { alreadyReported: true };
    }

    await consumeRateLimit(ctx, 'report', user._id);
    await ctx.db.insert('reports', {
      reporterId: user._id,
      targetType: 'user',
      targetId: args.targetUserId,
      reason,
      details: args.details?.trim().slice(0, LIMITS.reportDetailsMax) || undefined,
      createdAt: Date.now(),
    });

    return { alreadyReported: false };
  },
});

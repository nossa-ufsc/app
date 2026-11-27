import { internalMutation, internalQuery, type MutationCtx } from './_generated/server';
import type { Id } from './_generated/dataModel';
import { v } from 'convex/values';
import { campusValidator } from './validators';
import { formatDefaultDisplayName } from './lib/auth';
import { deleteDevicesForSession, deleteDevicesForUser } from './lib/pushDevices';
import {
  consumeRateLimit,
  GLOBAL_KEY,
  RATE_LIMIT_IDLE_MS,
  type RateLimitName,
} from './lib/rateLimit';

/** Sessão expira mesmo sendo renovada: depois disso, login de novo no CAS. */
const SESSION_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 180; // 180 dias

/** Máximo de disciplinas aceitas de uma grade (a maior grade real fica bem abaixo). */
const MAX_SUBJECTS = 40;

/**
 * Semestre fictício das matrículas da conta demo da revisão das lojas: as salas dela
 * ficam separadas das turmas reais, e o conteúdo é apagado pelo `semesterCleanup`.
 */
export const DEMO_ROOM_SEMESTER = 10001;

export const upsertUserFromAuth = internalMutation({
  args: {
    enrollmentNumber: v.string(),
    fullName: v.string(),
    course: v.optional(v.string()),
    courseCode: v.optional(v.string()),
    campus: v.optional(campusValidator),
    isReviewerDemo: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    // O curso vem sempre da matrícula: a cada login sobrescreve o que estiver salvo.
    const coursePatch = args.course ? { course: args.course, courseCode: args.courseCode } : {};
    const existing = await ctx.db
      .query('users')
      .withIndex('by_enrollment', (q) => q.eq('enrollmentNumber', args.enrollmentNumber))
      .unique();

    if (existing) {
      if (existing.suspendedAt) throw new Error('ACCOUNT_SUSPENDED');
      // Só grava o que mudou: cada escrita no usuário re-executa os feeds que mostram o autor.
      const changes = {
        ...(existing.fullName !== args.fullName ? { fullName: args.fullName } : {}),
        ...(args.course &&
        (existing.course !== args.course || existing.courseCode !== args.courseCode)
          ? coursePatch
          : {}),
        ...(args.campus && !existing.campus ? { campus: args.campus } : {}),
      };
      if (Object.keys(changes).length > 0) {
        await ctx.db.patch(existing._id, { ...changes, updatedAt: now });
      }
      return {
        userId: existing._id,
        displayName: existing.displayName,
        isNewUser: false,
        profileCompleted: !!existing.profileCompletedAt,
      };
    }

    const displayName = formatDefaultDisplayName(args.fullName);
    const userId = await ctx.db.insert('users', {
      enrollmentNumber: args.enrollmentNumber,
      fullName: args.fullName,
      displayName,
      ...coursePatch,
      campus: args.campus,
      privacy: {
        showSocials: true,
        showInClassmates: true,
      },
      badges: args.isReviewerDemo ? ['reviewer'] : ['verified_ufsc'],
      isReviewerDemo: args.isReviewerDemo,
      createdAt: now,
      updatedAt: now,
    });

    return {
      userId,
      displayName,
      isNewUser: true,
      profileCompleted: false,
    };
  },
});

export const replaceEnrollmentsForSemester = internalMutation({
  args: {
    userId: v.id('users'),
    semester: v.number(),
    campus: v.optional(campusValidator),
    subjects: v.array(
      v.object({
        code: v.string(),
        name: v.string(),
        classGroup: v.string(),
      })
    ),
  },
  handler: async (ctx, args) => {
    const subjects = args.subjects.slice(0, MAX_SUBJECTS).map((subject) => ({
      code: subject.code.trim().toUpperCase(),
      name: subject.name.trim(),
      classGroup: subject.classGroup.trim(),
    }));
    const existing = await ctx.db
      .query('enrollments')
      .withIndex('by_user_semester', (q) =>
        q.eq('userId', args.userId).eq('semester', args.semester)
      )
      .take(MAX_SUBJECTS * 2);

    // Diff incremental: só apaga o que saiu e insere o que entrou, evitando invalidar
    // as salas das disciplinas que não mudaram na grade.
    const key = (code: string, group: string) => `${code}|${group}`;
    const existingByKey = new Map(
      existing.map((row) => [key(row.subjectCode, row.classGroup), row])
    );
    const nextKeys = new Set(subjects.map((subject) => key(subject.code, subject.classGroup)));

    const toDelete = existing.filter((row) => !nextKeys.has(key(row.subjectCode, row.classGroup)));
    const toInsert = subjects.filter(
      (subject) => !existingByKey.has(key(subject.code, subject.classGroup))
    );
    if (toDelete.length === 0 && toInsert.length === 0) return;

    const now = Date.now();
    await Promise.all([
      ...toDelete.map((row) => ctx.db.delete(row._id)),
      ...toInsert.map((subject) =>
        ctx.db.insert('enrollments', {
          userId: args.userId,
          semester: args.semester,
          subjectCode: subject.code,
          subjectName: subject.name,
          classGroup: subject.classGroup,
          campus: args.campus,
          updatedAt: now,
        })
      ),
    ]);
  },
});

export const createSession = internalMutation({
  args: {
    userId: v.id('users'),
    refreshTokenHash: v.string(),
    expiresAt: v.number(),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert('authSessions', {
      userId: args.userId,
      refreshTokenHash: args.refreshTokenHash,
      expiresAt: args.expiresAt,
      createdAt: Date.now(),
    });
  },
});

export const getSessionByHash = internalQuery({
  args: { refreshTokenHash: v.string() },
  handler: async (ctx, args) => {
    const session = await ctx.db
      .query('authSessions')
      .withIndex('by_refresh_token_hash', (q) => q.eq('refreshTokenHash', args.refreshTokenHash))
      .unique();

    const now = Date.now();
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt < now ||
      session.createdAt + SESSION_MAX_AGE_MS < now
    ) {
      return null;
    }

    const user = await ctx.db.get(session.userId);
    if (!user || user.suspendedAt) return null;

    return { session, user };
  },
});

export const rotateSession = internalMutation({
  args: {
    sessionId: v.id('authSessions'),
    nextRefreshTokenHash: v.string(),
    nextExpiresAt: v.number(),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.sessionId, {
      refreshTokenHash: args.nextRefreshTokenHash,
      expiresAt: args.nextExpiresAt,
    });
  },
});

export const revokeSessionByHash = internalMutation({
  args: { refreshTokenHash: v.string() },
  handler: async (ctx, args) => {
    const session = await ctx.db
      .query('authSessions')
      .withIndex('by_refresh_token_hash', (q) => q.eq('refreshTokenHash', args.refreshTokenHash))
      .unique();
    if (session) {
      await deleteDevicesForSession(ctx, session._id);
      await ctx.db.delete(session._id);
    }
  },
});

/** Encerra todas as sessões de uma pessoa (suspensão pela moderação, exclusão da conta). */
export async function revokeAllSessions(ctx: MutationCtx, userId: Id<'users'>) {
  const sessions = await ctx.db
    .query('authSessions')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .take(200);
  await Promise.all(sessions.map((session) => ctx.db.delete(session._id)));
  // Inclui aparelhos registrados com JWT antigo, sem `sid`.
  await deleteDevicesForUser(ctx, userId);
  return sessions.length;
}

/** Dados mínimos para conferir que o token do CAGR é da mesma pessoa logada. */
export const getUserForCagrSync = internalQuery({
  args: { userId: v.id('users') },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user || user.suspendedAt) return null;
    return { enrollmentNumber: user.enrollmentNumber, campus: user.campus };
  },
});

/** Rate limit chamado pelas actions de login (que não acessam o banco direto). */
export const consumeAuthRateLimit = internalMutation({
  args: {
    name: v.union(
      v.literal('cagrExchange'),
      v.literal('reviewerLogin'),
      v.literal('enrollmentSync')
    ),
    key: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await consumeRateLimit(ctx, args.name satisfies RateLimitName, args.key ?? GLOBAL_KEY);
  },
});

/** Apaga sessões vencidas e buckets de rate limit parados (cron diário). */
export const purgeExpired = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const idleBuckets = await ctx.db
      .query('rateLimits')
      .withIndex('by_updated', (q) => q.lt('updatedAt', now - RATE_LIMIT_IDLE_MS))
      .take(1000);
    await Promise.all(idleBuckets.map((row) => ctx.db.delete(row._id)));

    // Logout e revogação já apagam a sessão; aqui saem as vencidas.
    const expired = await ctx.db
      .query('authSessions')
      .withIndex('by_expires', (q) => q.lt('expiresAt', now))
      .take(1000);
    for (const session of expired) {
      await deleteDevicesForSession(ctx, session._id);
      await ctx.db.delete(session._id);
    }
    return { buckets: idleBuckets.length, sessions: expired.length };
  },
});

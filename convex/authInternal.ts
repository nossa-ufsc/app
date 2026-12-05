import { internalMutation, internalQuery, type MutationCtx } from './_generated/server';
import type { Id } from './_generated/dataModel';
import { v } from 'convex/values';
import { campusValidator } from './validators';
import { formatDefaultDisplayName } from './lib/auth';
import { DEFAULT_CAMPUS } from './lib/campus';
import { deleteDevicesForSession, deleteDevicesForUser } from './lib/pushDevices';
import {
  assertRateLimitTokens,
  consumeRateLimit,
  GLOBAL_KEY,
  RATE_LIMIT_IDLE_MS,
  refundRateLimit,
  reserveRateLimit,
  type RateLimitName,
} from './lib/rateLimit';

/** Máximo de disciplinas aceitas de uma grade (a maior grade real fica bem abaixo). */
const MAX_SUBJECTS = 40;

/**
 * Semestre fictício das matrículas da conta demo da revisão das lojas: as salas dela
 * ficam separadas das turmas reais, e o conteúdo é apagado pelo `semesterCleanup`.
 */
export const DEMO_ROOM_SEMESTER = 10001;

/** Conta que já tem essa chave idUFSC. Prefere a do CAGR, se a pessoa tiver as duas. */
export const findEnrollmentByIdufscKey = internalQuery({
  args: { idufscKey: v.string() },
  handler: async (ctx, args): Promise<string | null> => {
    const users = await ctx.db
      .query('users')
      .withIndex('by_idufsc_key', (q) => q.eq('idufscKey', args.idufscKey))
      .take(5);
    const active = users.filter((u) => !u.enrollmentNumber.startsWith('deleted:'));
    const cagr = active.find((u) => !u.enrollmentNumber.startsWith('idufsc:'));
    return (cagr ?? active[0])?.enrollmentNumber ?? null;
  },
});

export const upsertUserFromAuth = internalMutation({
  args: {
    enrollmentNumber: v.string(),
    fullName: v.string(),
    course: v.optional(v.string()),
    courseCode: v.optional(v.string()),
    /**
     * Campus de vínculo vindo do CAGR: sobrescreve o salvo (transferência, troca de curso).
     * Ausente (idUFSC sem graduação): mantém o salvo ou cai em Florianópolis.
     */
    campus: v.optional(campusValidator),
    isReviewerDemo: v.optional(v.boolean()),
    /** Chave idUFSC (HMAC do id do CAS): liga a conta à pessoa mesmo sem o CAGR. */
    idufscKey: v.optional(v.string()),
    /** O nome veio do CAS ou é o genérico: só vale para conta nova. */
    keepExistingName: v.optional(v.boolean()),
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
        ...(!args.keepExistingName && existing.fullName !== args.fullName
          ? { fullName: args.fullName }
          : {}),
        ...(args.idufscKey && existing.idufscKey !== args.idufscKey
          ? { idufscKey: args.idufscKey }
          : {}),
        ...(args.course &&
        (existing.course !== args.course || existing.courseCode !== args.courseCode)
          ? coursePatch
          : {}),
        ...(args.campus && existing.campus !== args.campus ? { campus: args.campus } : {}),
        ...(!args.campus && !existing.campus ? { campus: DEFAULT_CAMPUS } : {}),
      };
      if (Object.keys(changes).length > 0) {
        await ctx.db.patch(existing._id, { ...changes, updatedAt: now });
      }
      return {
        userId: existing._id,
        displayName: existing.displayName,
        isNewUser: false,
        profileCompleted: !!existing.profileCompletedAt,
        campus: args.campus ?? existing.campus ?? DEFAULT_CAMPUS,
      };
    }

    const displayName = formatDefaultDisplayName(args.fullName);
    const userId = await ctx.db.insert('users', {
      enrollmentNumber: args.enrollmentNumber,
      fullName: args.fullName,
      displayName,
      ...(args.idufscKey ? { idufscKey: args.idufscKey } : {}),
      ...coursePatch,
      campus: args.campus ?? DEFAULT_CAMPUS,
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
      campus: args.campus ?? DEFAULT_CAMPUS,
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
        /** Onde a matéria tem aula; sem pista, vale o `campus` geral. */
        campus: v.optional(campusValidator),
      })
    ),
  },
  handler: async (ctx, args) => {
    const subjects = args.subjects.slice(0, MAX_SUBJECTS).map((subject) => ({
      code: subject.code.trim().toUpperCase(),
      name: subject.name.trim(),
      classGroup: subject.classGroup.trim(),
      campus: subject.campus ?? args.campus,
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
    // Linha que o catálogo tinha posto e o CAGR confirmou passa a ser do CAGR (e o
    // catálogo não a apaga mais).
    const toClaim = existing.filter(
      (row) => row.source === 'catalog' && nextKeys.has(key(row.subjectCode, row.classGroup))
    );
    if (toDelete.length === 0 && toInsert.length === 0 && toClaim.length === 0) return;

    const now = Date.now();
    await Promise.all([
      ...toDelete.map((row) => ctx.db.delete(row._id)),
      ...toClaim.map((row) => ctx.db.patch(row._id, { source: 'cagr' as const, updatedAt: now })),
      ...toInsert.map((subject) =>
        ctx.db.insert('enrollments', {
          userId: args.userId,
          semester: args.semester,
          subjectCode: subject.code,
          subjectName: subject.name,
          classGroup: subject.classGroup,
          campus: subject.campus,
          source: 'cagr' as const,
          updatedAt: now,
        })
      ),
    ]);
  },
});

/** Campus de vínculo novo vindo do CAGR (recarga da grade). */
export const setHomeCampus = internalMutation({
  args: { userId: v.id('users'), campus: campusValidator },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.userId, { campus: args.campus, updatedAt: Date.now() });
    return args.campus;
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

/**
 * O refresh token anterior segue aceito por até 24 h após a rotação (resposta perdida).
 * Custo aceito: quem roubar o anterior tem essa janela, mas os tokens ficam no SecureStore.
 */
const REFRESH_GRACE_MS = 24 * 60 * 60 * 1000;

/** Confere e gira na mesma mutation: renovações concorrentes não partem de um hash velho. */
export const rotateSessionByHash = internalMutation({
  args: {
    refreshTokenHash: v.string(),
    nextRefreshTokenHash: v.string(),
    nextExpiresAt: v.number(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    let session = await ctx.db
      .query('authSessions')
      .withIndex('by_refresh_token_hash', (q) => q.eq('refreshTokenHash', args.refreshTokenHash))
      .unique();
    let viaGrace = false;
    if (!session) {
      const previous = await ctx.db
        .query('authSessions')
        .withIndex('by_previous_refresh_token_hash', (q) =>
          q.eq('previousRefreshTokenHash', args.refreshTokenHash)
        )
        .first();
      if (previous?.rotatedAt && now - previous.rotatedAt <= REFRESH_GRACE_MS) {
        session = previous;
        viaGrace = true;
      }
    }

    // Sem teto absoluto: enquanto a pessoa abrir o app dentro da janela de `expiresAt`
    // (180 dias de inatividade), o refresh token gira e a sessão continua viva.
    if (!session || session.revokedAt || session.expiresAt < now) {
      return null;
    }

    const user = await ctx.db.get(session.userId);
    if (!user || user.suspendedAt) return null;

    await ctx.db.patch(session._id, {
      refreshTokenHash: args.nextRefreshTokenHash,
      expiresAt: args.nextExpiresAt,
      // Pelo anterior: mantém anterior e `rotatedAt` (sem ramo paralelo, a janela não estica).
      ...(viaGrace ? {} : { previousRefreshTokenHash: args.refreshTokenHash, rotatedAt: now }),
    });
    return { sessionId: session._id, userId: user._id };
  },
});

export const revokeSessionByHash = internalMutation({
  args: { refreshTokenHash: v.string() },
  handler: async (ctx, args) => {
    const current = await ctx.db
      .query('authSessions')
      .withIndex('by_refresh_token_hash', (q) => q.eq('refreshTokenHash', args.refreshTokenHash))
      .unique();
    // Logout com o token anterior (app não chegou a salvar o novo) também encerra a sessão.
    const session =
      current ??
      (await ctx.db
        .query('authSessions')
        .withIndex('by_previous_refresh_token_hash', (q) =>
          q.eq('previousRefreshTokenHash', args.refreshTokenHash)
        )
        .first());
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
  args: { userId: v.id('users'), sessionId: v.string() },
  handler: async (ctx, args) => {
    // Action não passa por `getCurrentUser`: confere aqui que a sessão do JWT não foi encerrada.
    const sessionId = ctx.db.normalizeId('authSessions', args.sessionId);
    const session = sessionId ? await ctx.db.get(sessionId) : null;
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt < Date.now() ||
      session.userId !== args.userId
    )
      return null;
    const user = await ctx.db.get(args.userId);
    if (!user || user.suspendedAt) return null;
    return { enrollmentNumber: user.enrollmentNumber, campus: user.campus };
  },
});

const authRateLimitName = v.union(
  v.literal('cagrExchange'),
  v.literal('cagrExchangeFailed'),
  v.literal('reviewerLogin'),
  v.literal('enrollmentSync'),
  v.literal('refreshSession'),
  v.literal('logout')
);

/** Rate limit chamado pelas actions de login (que não acessam o banco direto). */
export const consumeAuthRateLimit = internalMutation({
  args: { name: authRateLimitName, key: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await consumeRateLimit(ctx, args.name satisfies RateLimitName, args.key ?? GLOBAL_KEY);
  },
});

/** Só confere se ainda há ficha (bucket que é cobrado depois, em caso de falha). */
export const checkAuthRateLimit = internalMutation({
  args: { name: authRateLimitName },
  handler: async (ctx, args) => {
    await assertRateLimitTokens(ctx, args.name satisfies RateLimitName, GLOBAL_KEY);
  },
});

/**
 * Reserva (e não só confere) a ficha de falha: senão chamadas em paralelo passam juntas
 * enquanto o CAS responde.
 */
export const gateCagrExchange = internalMutation({
  args: {},
  handler: async (ctx) => {
    const failedShard = await reserveRateLimit(ctx, 'cagrExchangeFailed', GLOBAL_KEY);
    await consumeRateLimit(ctx, 'cagrExchange', GLOBAL_KEY);
    return { failedShard };
  },
});

/** Troca deu certo: devolve a ficha de falha reservada em `gateCagrExchange`. */
export const refundCagrExchange = internalMutation({
  args: { failedShard: v.string() },
  handler: async (ctx, args) => {
    await refundRateLimit(ctx, 'cagrExchangeFailed', args.failedShard);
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

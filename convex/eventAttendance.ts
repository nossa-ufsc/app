import { v } from 'convex/values';
import { paginationOptsValidator } from 'convex/server';
import { internalMutation, mutation, query, type QueryCtx } from './_generated/server';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { getCurrentUser, requireCurrentUser } from './lib/auth';
import {
  clampPage,
  createAuthorLoader,
  fail,
  getBlockedIds,
  type AuthorSummary,
} from './lib/community';
import { consumeRateLimit } from './lib/rateLimit';
import {
  ATTENDANCE_RETENTION_MS,
  bumpAttendance,
  eventEndsAt,
  getAttendanceCount,
  removeAttendee,
  resetAttendanceCounts,
} from './lib/attendance';

/**
 * "Confirmar presença" em eventos. Qualquer pessoa logada vê quem vai; a lista mostra
 * primeiro quem é do mesmo curso de quem olha. Os nomes somem 3 dias depois do fim do
 * evento (`purgeEnded`); só o total fica.
 */

const PREVIEW_LIMIT = 5;
const PREVIEW_SCAN = 40;
const PURGE_BATCH = 200;
const MY_STATUS_LIMIT = 200;
const emptyPage = { page: [] as AuthorSummary[], isDone: true, continueCursor: '' };

/**
 * Estado mínimo de presença do usuário logado (IDs de eventos confirmados + se ainda
 * precisa ver o aviso). Assinada uma vez na raiz do app para que o botão "Confirmar
 * presença" abra ativo de imediato em qualquer evento, sem esperar `getSummary`.
 */
export const getMyStatus = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return null;
    const rows = await ctx.db
      .query('eventAttendees')
      .withIndex('by_user', (q) => q.eq('userId', viewer._id))
      .take(MY_STATUS_LIMIT);
    return {
      eventIds: rows.map((row) => row.eventId),
      needsNotice: !viewer.attendanceNoticeAt,
    };
  },
});

async function loadVisibleEvent(ctx: QueryCtx, rawId: string) {
  const eventId = ctx.db.normalizeId('events', rawId);
  if (!eventId) return null;
  const event = await ctx.db.get(eventId);
  return event?.status === 'approved' ? event : null;
}

/**
 * Autores das linhas, sem contas suspensas/excluídas e sem bloqueio em nenhum sentido:
 * a lista diz onde a pessoa vai estar, então quem bloqueou alguém também some para ele.
 */
async function presentAttendees(
  ctx: QueryCtx,
  rows: Doc<'eventAttendees'>[],
  blocked: Set<string>,
  loadAuthor: ReturnType<typeof createAuthorLoader>
) {
  const candidates = rows.filter((row) => !blocked.has(row.userId));
  const users = await Promise.all(candidates.map((row) => ctx.db.get(row.userId)));
  const visibleIds = candidates
    .filter((_, idx) => users[idx] && !users[idx]!.suspendedAt)
    .map((row) => row.userId);
  return (await Promise.all(visibleIds.map((id) => loadAuthor(id)))).filter(
    (a): a is AuthorSummary => Boolean(a)
  );
}

/** Até este tanto de bloqueios, os totais descontam quem está bloqueado (uma leitura cada). */
const BLOCKED_DISCOUNT_MAX = 50;

/** Prévia do detalhe do evento: totais, até 5 rostos (curso primeiro) e se eu vou. */
export const getSummary = query({
  args: { eventId: v.string() },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return null;
    const event = await loadVisibleEvent(ctx, args.eventId);
    if (!event) return null;

    const courseCode = viewer.courseCode || undefined;
    const [rawTotal, rawSameCourse, mine, blocked] = await Promise.all([
      getAttendanceCount(ctx, event._id, undefined),
      courseCode ? getAttendanceCount(ctx, event._id, courseCode) : Promise.resolve(0),
      ctx.db
        .query('eventAttendees')
        .withIndex('by_event_user', (q) => q.eq('eventId', event._id).eq('userId', viewer._id))
        .unique(),
      getBlockedIds(ctx, viewer._id),
    ]);
    let total = rawTotal;
    let sameCourse = rawSameCourse;

    // Depois da limpeza só fica o total: sem linhas, a lista não tem o que mostrar.
    const listRemoved =
      rawTotal > 0 &&
      !(await ctx.db
        .query('eventAttendees')
        .withIndex('by_event_created', (q) => q.eq('eventId', event._id))
        .first());

    // Totais descontam os bloqueados para bater com a lista (com muitos, fica o bruto).
    if (!listRemoved && rawTotal > 0 && blocked.size > 0 && blocked.size <= BLOCKED_DISCOUNT_MAX) {
      const hidden = await Promise.all(
        [...blocked].map((userId) =>
          ctx.db
            .query('eventAttendees')
            .withIndex('by_event_user', (q) =>
              q.eq('eventId', event._id).eq('userId', userId as Id<'users'>)
            )
            .unique()
        )
      );
      for (const row of hidden) {
        if (!row) continue;
        total = Math.max(0, total - 1);
        if (courseCode && row.courseCode === courseCode) sameCourse = Math.max(0, sameCourse - 1);
      }
    }

    let preview: AuthorSummary[] = [];
    if (total > 0 && !listRemoved) {
      const loadAuthor = createAuthorLoader(ctx);
      const courseRows = courseCode
        ? await ctx.db
            .query('eventAttendees')
            .withIndex('by_event_course_created', (q) =>
              q.eq('eventId', event._id).eq('courseCode', courseCode)
            )
            .order('desc')
            .take(PREVIEW_SCAN)
        : [];
      preview = (await presentAttendees(ctx, courseRows, blocked, loadAuthor)).slice(
        0,
        PREVIEW_LIMIT
      );
      if (preview.length < PREVIEW_LIMIT) {
        const seen = new Set<string>(preview.map((a) => a._id));
        const recent = await ctx.db
          .query('eventAttendees')
          .withIndex('by_event_created', (q) => q.eq('eventId', event._id))
          .order('desc')
          .take(PREVIEW_SCAN);
        const others = await presentAttendees(
          ctx,
          recent.filter((row) => !seen.has(row.userId)),
          blocked,
          loadAuthor
        );
        preview = [...preview, ...others].slice(0, PREVIEW_LIMIT);
      }
    }

    return {
      total,
      sameCourse,
      course: courseCode ? (viewer.course ?? null) : null,
      preview,
      attending: Boolean(mine),
      endsAt: eventEndsAt(event),
      needsNotice: !viewer.attendanceNoticeAt,
      listRemoved,
    };
  },
});

/**
 * Lista completa em duas seções: `course` (mesmo curso de quem olha) e `others` (o resto;
 * todo mundo, para quem não tem curso). Mais recentes primeiro.
 */
export const listAttendees = query({
  args: {
    eventId: v.string(),
    section: v.union(v.literal('course'), v.literal('others')),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return emptyPage;
    const event = await loadVisibleEvent(ctx, args.eventId);
    if (!event) return emptyPage;

    const courseCode = viewer.courseCode || undefined;
    if (args.section === 'course' && !courseCode) return emptyPage;

    const result =
      args.section === 'course'
        ? await ctx.db
            .query('eventAttendees')
            .withIndex('by_event_course_created', (q) =>
              q.eq('eventId', event._id).eq('courseCode', courseCode)
            )
            .order('desc')
            .paginate(clampPage(args.paginationOpts))
        : await ctx.db
            .query('eventAttendees')
            .withIndex('by_event_created', (q) => q.eq('eventId', event._id))
            .order('desc')
            .paginate(clampPage(args.paginationOpts));

    const rows =
      args.section === 'others' && courseCode
        ? result.page.filter((row) => row.courseCode !== courseCode)
        : result.page;
    const blocked = await getBlockedIds(ctx, viewer._id);
    const page = await presentAttendees(ctx, rows, blocked, createAuthorLoader(ctx));
    return { ...result, page };
  },
});

/**
 * Confirma ou cancela a presença (idempotente: dois toques não contam duas vezes).
 * A primeira confirmação exige ter visto o aviso de que a presença fica visível.
 */
export const setAttending = mutation({
  args: {
    eventId: v.id('events'),
    attending: v.boolean(),
    acknowledgeNotice: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    await consumeRateLimit(ctx, 'attendance', user._id);
    const event = await ctx.db.get(args.eventId);
    if (!event) return fail('NOT_FOUND');

    const existing = await ctx.db
      .query('eventAttendees')
      .withIndex('by_event_user', (q) => q.eq('eventId', args.eventId).eq('userId', user._id))
      .unique();

    // Cancelar vale sempre, mesmo se o evento saiu do ar depois da confirmação.
    if (!args.attending) {
      if (existing) await removeAttendee(ctx, existing);
      return { attending: false };
    }
    if (event.status !== 'approved') return fail('NOT_FOUND');

    if (existing) return { attending: true };
    const endsAt = eventEndsAt(event);
    if (endsAt <= Date.now()) return fail('EVENT_ENDED');

    if (!user.attendanceNoticeAt) {
      if (!args.acknowledgeNotice) return fail('ATTENDANCE_NOTICE_REQUIRED');
      await ctx.db.patch(user._id, { attendanceNoticeAt: Date.now() });
    }

    // Lista já limpa (`purgeEnded`) e evento adiado: zera, senão a reconfirmação conta 2x.
    const anyRow = await ctx.db
      .query('eventAttendees')
      .withIndex('by_event_created', (q) => q.eq('eventId', args.eventId))
      .first();
    if (!anyRow) await resetAttendanceCounts(ctx, args.eventId);

    const courseCode = user.courseCode || undefined;
    await ctx.db.insert('eventAttendees', {
      eventId: args.eventId,
      userId: user._id,
      courseCode,
      eventEndsAt: endsAt,
      createdAt: Date.now(),
    });
    await bumpAttendance(ctx, args.eventId, courseCode, 1);
    return { attending: true };
  },
});

/**
 * Cron diário: apaga as presenças de eventos que acabaram há mais de 3 dias. O fim é
 * conferido de novo no evento (a fonte pode ter adiado a data). Fica só o total.
 */
export const purgeEnded = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - ATTENDANCE_RETENTION_MS;
    const rows = await ctx.db
      .query('eventAttendees')
      .withIndex('by_ends', (q) => q.lt('eventEndsAt', cutoff))
      .take(PURGE_BATCH);

    const events = new Map<Id<'events'>, Doc<'events'> | null>();
    const touched = new Set<Id<'events'>>();
    for (const row of rows) {
      if (!events.has(row.eventId)) events.set(row.eventId, await ctx.db.get(row.eventId));
      const event = events.get(row.eventId);
      const endsAt = event ? eventEndsAt(event) : row.eventEndsAt;
      if (endsAt >= cutoff) {
        await ctx.db.patch(row._id, { eventEndsAt: endsAt });
        continue;
      }
      await ctx.db.delete(row._id);
      touched.add(row.eventId);
    }

    // Lista vazia: os contadores por curso também saem (o total fica, sem dado pessoal).
    for (const eventId of touched) {
      const remaining = await ctx.db
        .query('eventAttendees')
        .withIndex('by_event_created', (q) => q.eq('eventId', eventId))
        .first();
      if (remaining) continue;
      const counts = await ctx.db
        .query('eventAttendanceCounts')
        .withIndex('by_event_course', (q) => q.eq('eventId', eventId))
        .take(1000);
      await Promise.all(
        counts.filter((c) => c.courseCode !== undefined).map((c) => ctx.db.delete(c._id))
      );
    }

    if (rows.length === PURGE_BATCH) {
      await ctx.scheduler.runAfter(0, internal.eventAttendance.purgeEnded, {});
    }
    return { scanned: rows.length, events: touched.size };
  },
});

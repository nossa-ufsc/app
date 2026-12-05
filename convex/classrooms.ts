import { v } from 'convex/values';
import { paginationOptsValidator } from 'convex/server';
import { action, internalMutation, mutation, query, type QueryCtx } from './_generated/server';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { getCurrentUser, requireCurrentUser } from './lib/auth';
import {
  assertCanPublish,
  clampPage,
  createAuthorLoader,
  fail,
  getBlockedIds,
  getEnrollment,
  isBlockedEitherWay,
  LIMITS,
} from './lib/community';
import { hasMaskedInsult } from './lib/maskedInsults';
import { consumeModerationBudget, consumeRateLimit, tryConsumeRateLimit } from './lib/rateLimit';
import { httpsUrlOrNull } from './lib/urls';
import { deadlineTypeValidator } from './validators';
import { moderateText, type ModerationResult } from './moderation';

const MAX_CLASS_SCAN = 250;
const CLASSMATES_PREVIEW_LIMIT = 3;
const emptyPage = { page: [], isDone: true, continueCursor: '' };

const normalizeSearch = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** O que o app recebe de cada data compartilhada (prévia da turma e lista completa). */
async function presentDeadline(
  ctx: QueryCtx,
  d: Doc<'sharedDeadlines'>,
  viewerId: Id<'users'>,
  loadAuthor: ReturnType<typeof createAuthorLoader>
) {
  const [createdBy, confirmed] = await Promise.all([
    loadAuthor(d.createdBy),
    ctx.db
      .query('sharedDeadlineConfirmations')
      .withIndex('by_deadline_user', (q) => q.eq('deadlineId', d._id).eq('userId', viewerId))
      .unique(),
  ]);
  return {
    _id: d._id,
    title: d.title,
    type: d.type,
    date: d.date,
    description: d.description ?? null,
    source: d.source ?? ('manual' as const),
    externalId: d.externalId ?? null,
    url: d.url ?? null,
    confirmationsCount: d.confirmationsCount,
    createdBy,
    isMine: d.createdBy === viewerId,
    confirmedByMe: Boolean(confirmed),
  };
}

/**
 * Turma do leitor numa disciplina (mantida para retrocompatibilidade com versões antigas
 * do app; as telas novas usam `getClassroomSummary`, `listClassmates` e `listUpcomingDeadlines`
 * separadas para não recarregar colegas a cada confirmação de data).
 */
export const getClassroom = query({
  args: { subjectCode: v.string() },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return null;
    const enrollment = await getEnrollment(ctx, viewer._id, args.subjectCode);
    if (!enrollment) return null;

    const blocked = await getBlockedIds(ctx, viewer._id);
    const loadAuthor = createAuthorLoader(ctx);

    const sameClass = await ctx.db
      .query('enrollments')
      .withIndex('by_subject_semester_group', (q) =>
        q
          .eq('subjectCode', enrollment.subjectCode)
          .eq('semester', enrollment.semester)
          .eq('classGroup', enrollment.classGroup)
      )
      .take(MAX_CLASS_SCAN);

    const classmates = (
      await Promise.all(
        sameClass
          .filter((row) => row.userId !== viewer._id && !blocked.has(row.userId))
          .map(async (row) => {
            const user = await ctx.db.get(row.userId);
            if (!user?.privacy.showInClassmates || user.suspendedAt) return null;
            return loadAuthor(row.userId);
          })
      )
    ).filter((c): c is NonNullable<typeof c> => !!c);

    const deadlines = await ctx.db
      .query('sharedDeadlines')
      .withIndex('by_subject_semester_status_date', (q) =>
        q
          .eq('subjectCode', enrollment.subjectCode)
          .eq('semester', enrollment.semester)
          .eq('status', 'active')
          .gte('date', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
      )
      .take(100);

    const visibleDeadlines = await Promise.all(
      deadlines
        .filter(
          (d) =>
            (!d.classGroup || d.classGroup === enrollment.classGroup) && !blocked.has(d.createdBy)
        )
        .map((d) => presentDeadline(ctx, d, viewer._id, loadAuthor))
    );

    return {
      semester: enrollment.semester,
      classGroup: enrollment.classGroup,
      // Contagem inclui quem não aparece na lista, para dar noção do tamanho da turma.
      classSize: sameClass.length,
      classmates,
      deadlines: visibleDeadlines,
    };
  },
});

/**
 * Resumo leve da turma (metadados + até 3 colegas visíveis). Não lê `sharedDeadlines`,
 * então confirmar ou criar datas nunca invalida nem re-executa a seção de colegas.
 */
export const getClassroomSummary = query({
  args: {
    subjectCode: v.string(),
    previewLimit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return null;
    const enrollment = await getEnrollment(ctx, viewer._id, args.subjectCode);
    if (!enrollment) return null;

    const previewLimit = Math.max(0, Math.min(args.previewLimit ?? CLASSMATES_PREVIEW_LIMIT, 10));
    const sameClass = await ctx.db
      .query('enrollments')
      .withIndex('by_subject_semester_group', (q) =>
        q
          .eq('subjectCode', enrollment.subjectCode)
          .eq('semester', enrollment.semester)
          .eq('classGroup', enrollment.classGroup)
      )
      .take(MAX_CLASS_SCAN);

    if (previewLimit === 0) {
      return {
        semester: enrollment.semester,
        classGroup: enrollment.classGroup,
        classSize: sameClass.length,
        classmatesPreview: [],
        hasMoreClassmates: false,
      };
    }

    const blocked = await getBlockedIds(ctx, viewer._id);
    const loadAuthor = createAuthorLoader(ctx);
    const candidates = sameClass.filter(
      (row) => row.userId !== viewer._id && !blocked.has(row.userId)
    );

    // Carrega em lotes pequenos e para assim que acha `previewLimit + 1` colegas visíveis.
    const visible: NonNullable<Awaited<ReturnType<typeof loadAuthor>>>[] = [];
    const targetCount = previewLimit + 1;
    const BATCH = 10;
    for (let i = 0; i < candidates.length && visible.length < targetCount; i += BATCH) {
      const slice = candidates.slice(i, i + BATCH);
      const users = await Promise.all(slice.map((row) => ctx.db.get(row.userId)));
      const visibleIds = slice
        .filter((_, idx) =>
          Boolean(users[idx]?.privacy.showInClassmates && !users[idx]?.suspendedAt)
        )
        .map((row) => row.userId);
      const needed = visibleIds.slice(0, targetCount - visible.length);
      if (needed.length > 0) {
        const authors = await Promise.all(needed.map((userId) => loadAuthor(userId)));
        for (const author of authors) {
          if (author) visible.push(author);
        }
      }
    }

    return {
      semester: enrollment.semester,
      classGroup: enrollment.classGroup,
      classSize: sameClass.length,
      classmatesPreview: visible.slice(0, previewLimit),
      hasMoreClassmates: visible.length > previewLimit,
    };
  },
});

/** Lista paginada de colegas da turma que optaram por aparecer (`showInClassmates`). */
export const listClassmates = query({
  args: {
    subjectCode: v.string(),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return emptyPage;
    const enrollment = await getEnrollment(ctx, viewer._id, args.subjectCode);
    if (!enrollment) return emptyPage;

    const result = await ctx.db
      .query('enrollments')
      .withIndex('by_subject_semester_group', (q) =>
        q
          .eq('subjectCode', enrollment.subjectCode)
          .eq('semester', enrollment.semester)
          .eq('classGroup', enrollment.classGroup)
      )
      .paginate(clampPage(args.paginationOpts));

    const blocked = await getBlockedIds(ctx, viewer._id);
    const loadAuthor = createAuthorLoader(ctx);
    const candidates = result.page.filter(
      (row) => row.userId !== viewer._id && !blocked.has(row.userId)
    );
    const users = await Promise.all(candidates.map((row) => ctx.db.get(row.userId)));
    const visibleIds = candidates
      .filter((_, idx) => Boolean(users[idx]?.privacy.showInClassmates && !users[idx]?.suspendedAt))
      .map((row) => row.userId);
    const page = (await Promise.all(visibleIds.map((userId) => loadAuthor(userId)))).filter(
      (c): c is NonNullable<typeof c> => Boolean(c)
    );
    return { ...result, page };
  },
});

/** Busca de colegas por nome ou curso (usada só enquanto há termo na barra de busca). */
export const searchClassmates = query({
  args: {
    subjectCode: v.string(),
    query: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    const term = normalizeSearch(args.query.trim());
    if (!viewer || !term) return [];
    const enrollment = await getEnrollment(ctx, viewer._id, args.subjectCode);
    if (!enrollment) return [];

    const blocked = await getBlockedIds(ctx, viewer._id);
    const loadAuthor = createAuthorLoader(ctx);
    const sameClass = await ctx.db
      .query('enrollments')
      .withIndex('by_subject_semester_group', (q) =>
        q
          .eq('subjectCode', enrollment.subjectCode)
          .eq('semester', enrollment.semester)
          .eq('classGroup', enrollment.classGroup)
      )
      .take(MAX_CLASS_SCAN);

    const candidates = sameClass.filter(
      (row) => row.userId !== viewer._id && !blocked.has(row.userId)
    );
    const users = await Promise.all(candidates.map((row) => ctx.db.get(row.userId)));
    const matchedIds = candidates
      .filter((_, idx) => {
        const user = users[idx];
        if (!user?.privacy.showInClassmates || user.suspendedAt) return false;
        return (
          normalizeSearch(user.displayName).includes(term) ||
          (user.course ? normalizeSearch(user.course).includes(term) : false)
        );
      })
      .slice(0, 50)
      .map((row) => row.userId);

    return (await Promise.all(matchedIds.map((userId) => loadAuthor(userId)))).filter(
      (c): c is NonNullable<typeof c> => Boolean(c)
    );
  },
});

/**
 * Próximas datas da turma (prévia na sala/detalhe e match no formulário da agenda).
 * Determinística (`from` vem do cliente) e desacoplada dos colegas da turma.
 */
export const listUpcomingDeadlines = query({
  args: {
    subjectCode: v.string(),
    from: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer || Number.isNaN(Date.parse(args.from))) {
      return { items: [], hasMore: false, hasPast: false };
    }
    const enrollment = await getEnrollment(ctx, viewer._id, args.subjectCode);
    if (!enrollment) return { items: [], hasMore: false, hasPast: false };

    const from = new Date(args.from).toISOString();
    const limit = Math.max(1, Math.min(args.limit ?? 3, 50));
    const blocked = await getBlockedIds(ctx, viewer._id);
    const loadAuthor = createAuthorLoader(ctx);

    const rows = await ctx.db
      .query('sharedDeadlines')
      .withIndex('by_subject_semester_status_date', (q) =>
        q
          .eq('subjectCode', enrollment.subjectCode)
          .eq('semester', enrollment.semester)
          .eq('status', 'active')
          .gte('date', from)
      )
      .order('asc')
      .take(Math.min(limit * 2 + 10, 80));

    const isVisible = (d: (typeof rows)[number]) =>
      (!d.classGroup || d.classGroup === enrollment.classGroup) && !blocked.has(d.createdBy);
    const visible = rows.filter(isVisible);
    const hasMore = visible.length > limit;
    // Só para decidir se "Ver todas" leva a algo (a lista completa tem a aba "Passadas").
    const pastRows = await ctx.db
      .query('sharedDeadlines')
      .withIndex('by_subject_semester_status_date', (q) =>
        q
          .eq('subjectCode', enrollment.subjectCode)
          .eq('semester', enrollment.semester)
          .eq('status', 'active')
          .lt('date', from)
      )
      .order('desc')
      .take(20);
    const hasPast = pastRows.some(isVisible);
    const items = await Promise.all(
      visible.slice(0, limit).map((d) => presentDeadline(ctx, d, viewer._id, loadAuthor))
    );
    return { items, hasMore, hasPast };
  },
});

const deadlineStatusFilterValidator = v.union(
  v.literal('all'),
  v.literal('mine'),
  v.literal('confirmed'),
  v.literal('unconfirmed')
);

/**
 * Todas as datas da turma no semestre, paginadas. `from` é o início do dia do leitor
 * (ISO): "próximas" vão dele em diante, da mais perto para a mais longe; "passadas"
 * vêm antes dele, da mais recente para a mais antiga.
 */
export const listDeadlines = query({
  args: {
    subjectCode: v.string(),
    when: v.union(v.literal('upcoming'), v.literal('past')),
    from: v.string(),
    type: v.optional(deadlineTypeValidator),
    status: v.optional(deadlineStatusFilterValidator),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return emptyPage;
    const enrollment = await getEnrollment(ctx, viewer._id, args.subjectCode);
    if (!enrollment || Number.isNaN(Date.parse(args.from))) return emptyPage;
    const from = new Date(args.from).toISOString();
    const upcoming = args.when === 'upcoming';
    const status = args.status ?? 'all';
    const typeFilter = args.type;

    const indexedQuery = typeFilter
      ? ctx.db.query('sharedDeadlines').withIndex('by_subject_semester_status_type_date', (q) => {
          const scoped = q
            .eq('subjectCode', enrollment.subjectCode)
            .eq('semester', enrollment.semester)
            .eq('status', 'active')
            .eq('type', typeFilter);
          return upcoming ? scoped.gte('date', from) : scoped.lt('date', from);
        })
      : status === 'mine'
        ? ctx.db
            .query('sharedDeadlines')
            .withIndex('by_subject_semester_status_creator_date', (q) => {
              const scoped = q
                .eq('subjectCode', enrollment.subjectCode)
                .eq('semester', enrollment.semester)
                .eq('status', 'active')
                .eq('createdBy', viewer._id);
              return upcoming ? scoped.gte('date', from) : scoped.lt('date', from);
            })
        : ctx.db.query('sharedDeadlines').withIndex('by_subject_semester_status_date', (q) => {
            const scoped = q
              .eq('subjectCode', enrollment.subjectCode)
              .eq('semester', enrollment.semester)
              .eq('status', 'active');
            return upcoming ? scoped.gte('date', from) : scoped.lt('date', from);
          });

    const result = await indexedQuery
      .order(upcoming ? 'asc' : 'desc')
      .filter((q) => {
        const classMatch = q.or(
          q.eq(q.field('classGroup'), undefined),
          q.eq(q.field('classGroup'), enrollment.classGroup)
        );
        return typeFilter && status === 'mine'
          ? q.and(classMatch, q.eq(q.field('createdBy'), viewer._id))
          : classMatch;
      })
      .paginate(clampPage(args.paginationOpts));

    const blocked = await getBlockedIds(ctx, viewer._id);
    const loadAuthor = createAuthorLoader(ctx);
    const page = (
      await Promise.all(
        result.page
          .filter((d) => !blocked.has(d.createdBy))
          .map((d) => presentDeadline(ctx, d, viewer._id, loadAuthor))
      )
    ).filter(
      (d) =>
        status === 'all' ||
        status === 'mine' ||
        (status === 'confirmed' ? d.confirmedByMe : !d.confirmedByMe)
    );
    return { ...result, page };
  },
});

const deadlineArgs = {
  subjectCode: v.string(),
  title: v.string(),
  type: deadlineTypeValidator,
  date: v.string(),
  description: v.optional(v.string()),
};

const DAY_MS = 24 * 60 * 60 * 1000;
/** Confirmações (contando quem criou) para a turma ser avisada da data. */
const DEADLINE_CONFIRMATIONS_TO_NOTIFY = 2;

/** Aceita data ISO (`2026-12-01` ou com hora) entre ontem e daqui a ~1 ano; devolve ISO completo. */
function parseDeadlineDate(raw: string) {
  const time = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(raw)
    ? Date.parse(raw)
    : NaN;
  const now = Date.now();
  if (Number.isNaN(time) || time < now - DAY_MS || time > now + 400 * DAY_MS) {
    return fail('INVALID_DATE');
  }
  return new Date(time).toISOString();
}

/** Valida, gasta as fichas de rate limit (antes da IA) e devolve o que gravar. */
export const beginDeadline = internalMutation({
  args: deadlineArgs,
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    assertCanPublish(user);
    const enrollment = await getEnrollment(ctx, user._id, args.subjectCode);
    if (!enrollment) fail('NOT_ENROLLED');

    const title = args.title.trim();
    if (title.length < LIMITS.deadlineTitleMin || title.length > LIMITS.deadlineTitleMax)
      fail('TITLE_LENGTH');
    const description = args.description?.trim() || undefined;
    if (description && description.length > LIMITS.deadlineDescriptionMax) fail('BODY_LENGTH');
    const date = parseDeadlineDate(args.date);

    await consumeModerationBudget(ctx, user._id, 'deadline');
    return {
      createdBy: user._id,
      subjectCode: enrollment!.subjectCode,
      semester: enrollment!.semester,
      classGroup: enrollment!.classGroup,
      title,
      date,
      description,
    };
  },
});

export const insertDeadline = internalMutation({
  args: {
    createdBy: v.id('users'),
    subjectCode: v.string(),
    semester: v.number(),
    classGroup: v.string(),
    title: v.string(),
    type: deadlineTypeValidator,
    date: v.string(),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.createdBy);
    if (!user || user.suspendedAt) return fail('ACCOUNT_SUSPENDED');
    const enrollment = await getEnrollment(ctx, args.createdBy, args.subjectCode, args.semester);
    if (!enrollment || enrollment.classGroup !== args.classGroup) return fail('NOT_ENROLLED');

    const id = await ctx.db.insert('sharedDeadlines', {
      ...args,
      confirmationsCount: 1,
      status: 'active',
      createdAt: Date.now(),
    });
    // Quem cria já confirma a data.
    await ctx.db.insert('sharedDeadlineConfirmations', {
      deadlineId: id,
      userId: args.createdBy,
      createdAt: Date.now(),
    });
    return id;
  },
});

export const shareDeadline = action({
  args: deadlineArgs,
  handler: async (
    ctx,
    args
  ): Promise<
    { ok: true; deadlineId: Id<'sharedDeadlines'> } | { ok: false; moderation: ModerationResult }
  > => {
    const prepared = await ctx.runMutation(internal.classrooms.beginDeadline, args);
    const verdict = await moderateText(
      [prepared.title, prepared.description].filter(Boolean).join('\n')
    );
    if (!verdict.allowed) return { ok: false, moderation: verdict };

    const deadlineId = await ctx.runMutation(internal.classrooms.insertDeadline, {
      ...prepared,
      type: args.type,
    });
    return { ok: true, deadlineId };
  },
});

export const toggleDeadlineConfirmation = mutation({
  args: { deadlineId: v.id('sharedDeadlines') },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    await consumeRateLimit(ctx, 'vote', user._id);
    const deadline = await ctx.db.get(args.deadlineId);
    const enrollment = deadline
      ? await getEnrollment(ctx, user._id, deadline.subjectCode, deadline.semester)
      : null;
    if (
      !deadline ||
      deadline.status !== 'active' ||
      !enrollment ||
      (deadline.classGroup && deadline.classGroup !== enrollment.classGroup) ||
      (await isBlockedEitherWay(ctx, user._id, deadline.createdBy))
    )
      return fail('NOT_FOUND');

    const existing = await ctx.db
      .query('sharedDeadlineConfirmations')
      .withIndex('by_deadline_user', (q) =>
        q.eq('deadlineId', args.deadlineId).eq('userId', user._id)
      )
      .unique();
    if (existing) {
      await ctx.db.delete(existing._id);
    } else {
      await ctx.db.insert('sharedDeadlineConfirmations', {
        deadlineId: args.deadlineId,
        userId: user._id,
        createdAt: Date.now(),
      });
    }
    const confirmationsCount = Math.max(0, deadline.confirmationsCount + (existing ? -1 : 1));
    // Segunda confirmação: a data parece real, avisa a turma (uma vez por data).
    const notifyClass =
      !existing &&
      confirmationsCount === DEADLINE_CONFIRMATIONS_TO_NOTIFY &&
      !deadline.classNotifiedAt &&
      (await tryConsumeRateLimit(
        ctx,
        'classDeadlinePush',
        `${deadline.subjectCode}|${deadline.semester}|${deadline.classGroup ?? ''}`
      ));
    await ctx.db.patch(args.deadlineId, {
      confirmationsCount,
      ...(notifyClass ? { classNotifiedAt: Date.now() } : {}),
    });
    if (notifyClass) {
      await ctx.scheduler.runAfter(0, internal.notifications.fanOutClass, {
        deadlineId: args.deadlineId,
        cursor: null,
      });
    }
    return { confirmed: !existing };
  },
});

/** Quem compartilhou pode apagar a própria data (com as confirmações). */
export const removeDeadline = mutation({
  args: { deadlineId: v.id('sharedDeadlines') },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const deadline = await ctx.db.get(args.deadlineId);
    if (!deadline || deadline.createdBy !== user._id) return fail('FORBIDDEN');
    await ctx.db.patch(args.deadlineId, { status: 'deleted' as const });
  },
});

const normalizeTitleForDedup = (value: string) =>
  normalizeSearch(value)
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const titlesLookSimilar = (a: string, b: string) => {
  const na = normalizeTitleForDedup(a);
  const nb = normalizeTitleForDedup(b);
  if (!na || !nb) return false;
  return na === nb || (na.length >= 6 && nb.includes(na)) || (nb.length >= 6 && na.includes(nb));
};

/**
 * Sincronização colaborativa de atividades oficiais do Moodle para a turma:
 * qualquer aluno matriculado que abrir o app faz upsert dos eventos públicos
 * (sem nunca enviar o token do Moodle ao servidor).
 * - Dedup determinístico por `(subjectCode, semester, externalId)`;
 * - Dedup por proximidade (±1 dia + título parecido) com datas manuais da turma;
 * - Atualiza data/título automaticamente se o professor alterar no Moodle;
 * - Dispara push para a turma (com rate limit) quando surge uma entrega nova.
 */
const MOODLE_EXTERNAL_ID = /^moodle:\d+:[a-z][a-z0-9_]{0,31}:\d+$/;
const MOODLE_ALLOWED_HOST = 'presencial.moodle.ufsc.br';

function moodleUrlOrNull(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const safe = httpsUrlOrNull(raw);
  if (!safe) return undefined;
  try {
    return new URL(safe).hostname.toLowerCase() === MOODLE_ALLOWED_HOST ? safe : undefined;
  } catch {
    return undefined;
  }
}

export const syncMoodleDeadlines = mutation({
  args: {
    subjectCode: v.string(),
    items: v.array(
      v.object({
        externalId: v.string(),
        title: v.string(),
        type: deadlineTypeValidator,
        date: v.string(),
        description: v.optional(v.string()),
        url: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    if (!user.acceptedGuidelinesAt) return { inserted: 0, updated: 0, linked: 0 };
    const enrollment = await getEnrollment(ctx, user._id, args.subjectCode);
    if (!enrollment) return { inserted: 0, updated: 0, linked: 0 };

    const batch = args.items.slice(0, 30);
    if (batch.length === 0) return { inserted: 0, updated: 0, linked: 0 };
    if (!(await tryConsumeRateLimit(ctx, 'moodleDeadlineSync', user._id))) {
      return { inserted: 0, updated: 0, linked: 0 };
    }

    const now = Date.now();
    const minWindowIso = new Date(now - 30 * DAY_MS).toISOString();
    const existingClassDeadlines = await ctx.db
      .query('sharedDeadlines')
      .withIndex('by_subject_semester_status_date', (q) =>
        q
          .eq('subjectCode', enrollment.subjectCode)
          .eq('semester', enrollment.semester)
          .eq('status', 'active')
          .gte('date', minWindowIso)
      )
      .take(100);

    const sameGroupActive = existingClassDeadlines.filter(
      (d) => !d.classGroup || d.classGroup === enrollment.classGroup
    );

    // Matrículas adicionadas só pelo catálogo (sem CAGR) não disparam push para a turma.
    const canNotifyClass = enrollment.source !== 'catalog';

    let inserted = 0;
    let updated = 0;
    let linked = 0;

    for (const raw of batch) {
      if (!MOODLE_EXTERNAL_ID.test(raw.externalId)) continue;
      const title = raw.title.trim().slice(0, LIMITS.deadlineTitleMax);
      if (title.length < LIMITS.deadlineTitleMin) continue;
      const parsedTime = Date.parse(raw.date);
      if (Number.isNaN(parsedTime) || parsedTime > now + 400 * DAY_MS) continue;
      const isoDate = new Date(parsedTime).toISOString();
      const description =
        raw.description?.trim().slice(0, LIMITS.deadlineDescriptionMax) || undefined;
      if (hasMaskedInsult([title, description].filter(Boolean).join('\n'))) continue;
      const url = moodleUrlOrNull(raw.url);

      // 1) Dedup determinístico por externalId.
      const byExternal = await ctx.db
        .query('sharedDeadlines')
        .withIndex('by_subject_semester_external', (q) =>
          q
            .eq('subjectCode', enrollment.subjectCode)
            .eq('semester', enrollment.semester)
            .eq('externalId', raw.externalId)
        )
        .filter((q) =>
          q.or(
            q.eq(q.field('classGroup'), undefined),
            q.eq(q.field('classGroup'), enrollment.classGroup)
          )
        )
        .first();

      if (byExternal) {
        if (byExternal.status !== 'active') continue;
        // Só quem criou o registro pode sobrescrever título/descrição/URL para evitar adulteração por terceiros.
        if (byExternal.createdBy !== user._id) continue;
        const changed =
          byExternal.title !== title ||
          byExternal.date !== isoDate ||
          byExternal.type !== raw.type ||
          byExternal.description !== description ||
          byExternal.url !== url;
        if (changed) {
          await ctx.db.patch(byExternal._id, {
            title,
            date: isoDate,
            type: raw.type,
            description,
            url,
            source: 'moodle',
          });
          updated++;
        }
        continue;
      }

      // 2) Dedup com evento manual já cadastrado na turma (±1 dia + título parecido).
      const manualMatch = sameGroupActive.find((d) => {
        if (d.externalId) return false;
        const diff = Math.abs(Date.parse(d.date) - parsedTime);
        return diff <= DAY_MS && titlesLookSimilar(d.title, title);
      });

      if (manualMatch) {
        if (manualMatch.createdBy !== user._id) continue;
        await ctx.db.patch(manualMatch._id, {
          source: 'moodle',
          externalId: raw.externalId,
          url,
          date: isoDate,
          confirmationsCount: Math.max(
            manualMatch.confirmationsCount,
            DEADLINE_CONFIRMATIONS_TO_NOTIFY
          ),
        });
        linked++;
        continue;
      }

      // 3) Novo evento oficial do Moodle.
      const isFuture = parsedTime >= now - DAY_MS;
      const shouldNotify =
        canNotifyClass &&
        isFuture &&
        (await tryConsumeRateLimit(
          ctx,
          'classDeadlinePush',
          `${enrollment.subjectCode}|${enrollment.semester}|${enrollment.classGroup}`
        ));

      const deadlineId = await ctx.db.insert('sharedDeadlines', {
        subjectCode: enrollment.subjectCode,
        semester: enrollment.semester,
        classGroup: enrollment.classGroup,
        title,
        type: raw.type,
        date: isoDate,
        description,
        url,
        source: 'moodle',
        externalId: raw.externalId,
        createdBy: user._id,
        confirmationsCount: DEADLINE_CONFIRMATIONS_TO_NOTIFY,
        ...(shouldNotify ? { classNotifiedAt: now } : {}),
        status: 'active',
        createdAt: now,
      });

      if (shouldNotify) {
        await ctx.scheduler.runAfter(0, internal.notifications.fanOutClass, {
          deadlineId,
          cursor: null,
        });
      }
      inserted++;
    }

    return { inserted, updated, linked };
  },
});

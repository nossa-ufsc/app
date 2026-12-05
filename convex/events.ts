import { paginationOptsValidator } from 'convex/server';
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type QueryCtx,
} from './_generated/server';
import { internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import { v } from 'convex/values';
import { requireCurrentUser } from './lib/auth';
import { assertCanPublish, clampPage, fail } from './lib/community';
import { staticLinkCheck } from './lib/linkSafety';
import { consumeRateLimit } from './lib/rateLimit';
import { claimUpload, releaseUpload } from './lib/uploads';
import { isValidImage } from './lib/verifyAttachment';
import { generateUploadUrl as generateUserUploadUrl } from './uploads';
import { httpsUrlOrNull } from './lib/urls';
import { sameData } from './lib/sameData';
import {
  campusValidator,
  eventAgeRatingValidator,
  eventCategoryValidator,
  eventSourceValidator,
  eventStatusValidator,
} from './validators';

async function serializeEvent(ctx: QueryCtx, doc: Doc<'events'>) {
  const imageUrl = doc.imageStorageId
    ? ((await ctx.storage.getUrl(doc.imageStorageId)) ?? doc.imageUrl ?? '')
    : (doc.imageUrl ?? '');

  return {
    id: doc._id,
    created_at: new Date(doc.createdAt).toISOString(),
    name: doc.name,
    start_date: doc.startDate,
    end_date: doc.endDate,
    location: doc.location,
    image_url: imageUrl,
    campus: doc.campus,
    created_by: {
      name: doc.createdBy.name,
      enrollmentNumber: '',
      userId: doc.createdByUserId ?? null,
    },
    ticket_url: doc.ticketUrl ?? null,
    status: doc.status,
    source: doc.source,
    description: doc.description ?? null,
    tags: doc.tags ?? null,
    category: doc.category ?? null,
    info_url: doc.infoUrl ?? null,
    is_free: doc.isFree ?? null,
    is_all_day: doc.isAllDay ?? false,
    updated_at: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : null,
    instagram_url: doc.instagramUrl ?? null,
    age_rating: doc.ageRating ?? null,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_LISTED_EVENTS = 300;
/** `YYYY-MM-DD` (versões antigas) ou instante UTC `YYYY-MM-DDTHH:MM:SS` (meia-noite local). */
const CUTOFF_PATTERN = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2})?$/;
const CANONICAL_CATEGORIES = [
  'festa',
  'palestra',
  'curso',
  'cultura',
  'academico',
  'esporte',
  'saude',
  'outro',
] as const;

type CanonicalCategory = (typeof CANONICAL_CATEGORIES)[number];
const KNOWN_CATEGORIES = new Set<string>(CANONICAL_CATEGORIES);

function effectiveCategory(doc: Pick<Doc<'events'>, 'category' | 'source'>): CanonicalCategory {
  if (doc.category && KNOWN_CATEGORIES.has(doc.category)) return doc.category as CanonicalCategory;
  return doc.source === 'ufsc' ? 'outro' : 'festa';
}

/**
 * Corte de `endDate` (texto ISO em UTC, comparado por ordem lexicográfica). O app manda a
 * meia-noite local já em UTC: só o dia local (`2026-11-27`) deixava passar o que terminou
 * entre 21h e 23:59 de ontem em Brasília, que em UTC já é o dia seguinte.
 */
function resolveCutoff(minEndDateIso: string | undefined) {
  const floor = new Date(Date.now() - 2 * DAY_MS).toISOString().slice(0, 19);
  const requested = minEndDateIso?.replace(/(\.\d+)?Z$/, '') ?? '';
  return CUTOFF_PATTERN.test(requested) && requested > floor ? requested : floor;
}

/**
 * Eventos aprovados do campus que ainda não terminaram (mantida para versões antigas do app;
 * o app novo usa `listPaginated`, `listPreview`, `listAvailableCategories` e `getByIds`).
 */
export const listByCampus = query({
  args: {
    campus: campusValidator,
    minEndDateIso: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const cutoff = resolveCutoff(args.minEndDateIso);

    const rows = await ctx.db
      .query('events')
      .withIndex('by_campus_status_end', (q) =>
        q.eq('campus', args.campus).eq('status', 'approved').gte('endDate', cutoff)
      )
      .take(MAX_LISTED_EVENTS);

    rows.sort((a, b) => a.startDate.localeCompare(b.startDate));
    return await Promise.all(rows.map((doc) => serializeEvent(ctx, doc)));
  },
});

function queryApprovedEventsByCategory(
  ctx: QueryCtx,
  campus: Doc<'events'>['campus'],
  cutoff: string,
  category?: CanonicalCategory
) {
  // Categorias com campo explícito usam o índice composto direto; 'festa' e 'outro'
  // também contemplam registros legados sem `category` gravado (regra de fallback por `source`).
  if (!category) {
    return ctx.db
      .query('events')
      .withIndex('by_campus_status_end', (q) =>
        q.eq('campus', campus).eq('status', 'approved').gte('endDate', cutoff)
      )
      .order('asc');
  }

  if (category !== 'festa' && category !== 'outro') {
    return ctx.db
      .query('events')
      .withIndex('by_campus_status_category_end', (q) =>
        q
          .eq('campus', campus)
          .eq('status', 'approved')
          .eq('category', category)
          .gte('endDate', cutoff)
      )
      .order('asc');
  }

  return ctx.db
    .query('events')
    .withIndex('by_campus_status_end', (q) =>
      q.eq('campus', campus).eq('status', 'approved').gte('endDate', cutoff)
    )
    .order('asc')
    .filter((q) => {
      const isLegacy = q.or(q.eq(q.field('category'), undefined), q.eq(q.field('category'), null));
      return category === 'outro'
        ? q.or(q.eq(q.field('category'), 'outro'), q.and(isLegacy, q.eq(q.field('source'), 'ufsc')))
        : q.or(
            q.eq(q.field('category'), 'festa'),
            q.and(isLegacy, q.neq(q.field('source'), 'ufsc'))
          );
    });
}

/** Prévia enxuta para o carrossel da Home (em vez de baixar 300 eventos e fatiar 8). */
export const listPreview = query({
  args: {
    campus: campusValidator,
    minEndDateIso: v.string(),
    limit: v.optional(v.number()),
    category: v.optional(eventCategoryValidator),
  },
  handler: async (ctx, args) => {
    const cutoff = resolveCutoff(args.minEndDateIso);
    const limit = Math.max(1, Math.min(args.limit ?? 8, 20));
    const takeLimit = Math.min(limit * 3, 36);

    const rows = await queryApprovedEventsByCategory(ctx, args.campus, cutoff, args.category).take(
      takeLimit
    );

    rows.sort((a, b) => a.startDate.localeCompare(b.startDate));
    return await Promise.all(rows.slice(0, limit).map((doc) => serializeEvent(ctx, doc)));
  },
});

/** Lista paginada de eventos aprovados do campus, com filtro opcional de categoria. */
export const listPaginated = query({
  args: {
    campus: campusValidator,
    minEndDateIso: v.string(),
    category: v.optional(eventCategoryValidator),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const cutoff = resolveCutoff(args.minEndDateIso);
    const result = await queryApprovedEventsByCategory(
      ctx,
      args.campus,
      cutoff,
      args.category
    ).paginate(clampPage(args.paginationOpts));

    return {
      ...result,
      page: await Promise.all(result.page.map((doc) => serializeEvent(ctx, doc))),
    };
  },
});

/** Categorias presentes nos próximos eventos do campus (payload minúsculo, sem URLs de storage). */
export const listAvailableCategories = query({
  args: {
    campus: campusValidator,
    minEndDateIso: v.string(),
  },
  handler: async (ctx, args) => {
    const cutoff = resolveCutoff(args.minEndDateIso);
    const rows = await ctx.db
      .query('events')
      .withIndex('by_campus_status_end', (q) =>
        q.eq('campus', args.campus).eq('status', 'approved').gte('endDate', cutoff)
      )
      .take(150);

    const present = new Set<CanonicalCategory>();
    for (const doc of rows) {
      present.add(effectiveCategory(doc));
      if (present.size === CANONICAL_CATEGORIES.length) break;
    }
    return CANONICAL_CATEGORIES.filter((c) => present.has(c));
  },
});

/** Busca apenas os eventos salvos na agenda local para manter seus snapshots atualizados. */
export const getByIds = query({
  args: { ids: v.array(v.string()) },
  handler: async (ctx, args) => {
    const normalized = Array.from(
      new Set(
        args.ids
          .slice(0, 50)
          .map((raw) => ctx.db.normalizeId('events', raw))
          .filter((id): id is NonNullable<typeof id> => id !== null)
      )
    );
    if (normalized.length === 0) return [];
    const docs = await Promise.all(normalized.map((id) => ctx.db.get(id)));
    const approved = docs.filter((doc): doc is Doc<'events'> => doc?.status === 'approved');
    return await Promise.all(approved.map((doc) => serializeEvent(ctx, doc)));
  },
});

export const getById = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const eventId = ctx.db.normalizeId('events', args.id);
    if (!eventId) return null;

    const doc = await ctx.db.get(eventId);
    if (!doc || doc.status !== 'approved') return null;

    return await serializeEvent(ctx, doc);
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => generateUserUploadUrl(ctx),
});

const EVENT_LIMITS = { name: 120, location: 160, description: 2000 };
/** Eventos esperando moderação por pessoa (o resto espera a fila andar). */
const MAX_PENDING_PER_USER = 3;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;

function requireText(value: string, max: number) {
  const text = value.trim();
  if (!text || text.length > max) fail('EVENT_FIELD_LENGTH');
  return text;
}

export const createUserEvent = mutation({
  args: {
    name: v.string(),
    location: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    imageStorageId: v.id('_storage'),
    ticketUrl: v.optional(v.union(v.string(), v.null())),
    description: v.optional(v.union(v.string(), v.null())),
    category: v.optional(v.union(eventCategoryValidator, v.null())),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    assertCanPublish(user);
    const now = Date.now();
    // O evento vai para o campus de vínculo (vem do CAGR), não para o que está sendo visto.
    if (!user.campus) fail('CAMPUS_REQUIRED');

    const name = requireText(args.name, EVENT_LIMITS.name);
    const location = requireText(args.location, EVENT_LIMITS.location);
    const description = args.description?.trim() || null;
    if (description && description.length > EVENT_LIMITS.description) fail('EVENT_FIELD_LENGTH');
    const start = ISO_DATE.test(args.startDate) ? Date.parse(args.startDate) : NaN;
    const end = ISO_DATE.test(args.endDate) ? Date.parse(args.endDate) : NaN;
    if (
      Number.isNaN(start) ||
      Number.isNaN(end) ||
      end < start ||
      end < now ||
      start > now + 365 * DAY_MS
    )
      fail('INVALID_DATE');
    const ticketUrl = args.ticketUrl ? httpsUrlOrNull(args.ticketUrl) : null;
    if (args.ticketUrl && (!ticketUrl || staticLinkCheck(ticketUrl))) fail('INVALID_URL');

    const pending = await ctx.db
      .query('events')
      .withIndex('by_creator', (q) => q.eq('createdByUserId', user._id))
      .order('desc')
      .take(20);
    if (pending.filter((event) => event.status === 'pending').length >= MAX_PENDING_PER_USER)
      fail('RATE_LIMITED');
    await consumeRateLimit(ctx, 'event', user._id);
    const image = await claimUpload(ctx, args.imageStorageId, user._id, 'event');

    const eventId = await ctx.db.insert('events', {
      name,
      location,
      // Sempre em UTC: as listas filtram e ordenam `endDate` como texto.
      startDate: new Date(start).toISOString(),
      endDate: new Date(end).toISOString(),
      campus: user.campus!,
      imageStorageId: args.imageStorageId,
      createdByUserId: user._id,
      createdBy: {
        name: user.displayName,
      },
      ticketUrl,
      description,
      category: args.category ?? 'festa',
      status: 'pending',
      source: 'user',
      createdAt: now,
      updatedAt: now,
    });

    // Mutation não lê o storage: os bytes da imagem são conferidos numa action.
    await ctx.scheduler.runAfter(0, internal.events.verifyEventImage, {
      eventId,
      storageId: args.imageStorageId,
      contentType: image.contentType,
    });

    return { id: eventId };
  },
});

const IMAGE_CHECK_RETRIES = 3;
const IMAGE_CHECK_RETRY_MS = 60 * 1000;

/** Confere que a imagem do evento é mesmo JPEG/PNG/WebP; se não for, recusa o evento. */
export const verifyEventImage = internalAction({
  args: {
    eventId: v.id('events'),
    storageId: v.id('_storage'),
    contentType: v.string(),
    attempt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    let valid: boolean | null;
    try {
      const blob = await ctx.storage.get(args.storageId);
      // Sem arquivo: evento já recusado ou apagado.
      if (!blob) return;
      valid = await isValidImage(blob, args.contentType);
    } catch (error) {
      valid = null;
      const attempt = args.attempt ?? 0;
      if (attempt < IMAGE_CHECK_RETRIES) {
        await ctx.scheduler.runAfter(
          IMAGE_CHECK_RETRY_MS * (attempt + 1),
          internal.events.verifyEventImage,
          { ...args, attempt: attempt + 1 }
        );
        return;
      }
      console.error('Imagem do evento não conferida após retentativas', args.eventId, error);
      // Fail closed: não manter imagem não validada anexada ao evento.
      valid = false;
    }
    if (valid !== false) return;
    await ctx.runMutation(internal.events.rejectInvalidImage, {
      eventId: args.eventId,
      storageId: args.storageId,
    });
  },
});

export const rejectInvalidImage = internalMutation({
  args: { eventId: v.id('events'), storageId: v.id('_storage') },
  handler: async (ctx, args) => {
    await releaseUpload(ctx, args.storageId);
    const event = await ctx.db.get(args.eventId);
    if (!event || event.imageStorageId !== args.storageId) return;
    await ctx.db.patch(event._id, {
      imageStorageId: undefined,
      // Arquivo disfarçado de imagem: o evento não chega à fila da moderação.
      ...(event.status === 'pending' ? { status: 'rejected' as const } : {}),
      updatedAt: Date.now(),
    });
  },
});

const MAX_PIPELINE_BATCH = 500;

/** Compara só os campos que o pipeline manda (ignora `_id`, datas de controle etc.). */
function sameFields(doc: Doc<'events'>, payload: Partial<Doc<'events'>>) {
  return Object.entries(payload).every(([field, value]) =>
    sameData(doc[field as keyof Doc<'events'>] ?? null, value ?? null)
  );
}

export const upsertManyFromPipeline = internalMutation({
  args: {
    events: v.array(
      v.object({
        externalId: v.string(),
        name: v.string(),
        startDate: v.string(),
        endDate: v.string(),
        location: v.string(),
        imageUrl: v.optional(v.string()),
        campus: campusValidator,
        createdByName: v.string(),
        ticketUrl: v.optional(v.union(v.string(), v.null())),
        status: v.optional(eventStatusValidator),
        source: eventSourceValidator,
        description: v.optional(v.union(v.string(), v.null())),
        tags: v.optional(v.union(v.array(v.string()), v.null())),
        category: v.optional(v.union(eventCategoryValidator, v.null())),
        infoUrl: v.optional(v.union(v.string(), v.null())),
        isFree: v.optional(v.union(v.boolean(), v.null())),
        isAllDay: v.optional(v.boolean()),
        instagramUrl: v.optional(v.union(v.string(), v.null())),
        ageRating: v.optional(v.union(eventAgeRatingValidator, v.null())),
      })
    ),
  },
  handler: async (ctx, args) => {
    if (args.events.length > MAX_PIPELINE_BATCH) {
      throw new Error(`Lote grande demais (máx. ${MAX_PIPELINE_BATCH} eventos por chamada).`);
    }
    const now = Date.now();
    let inserted = 0;
    let updated = 0;
    let unchanged = 0;

    for (const item of args.events) {
      const existing = await ctx.db
        .query('events')
        .withIndex('by_external_id', (q) => q.eq('externalId', item.externalId))
        .unique();

      const payload = {
        externalId: item.externalId,
        name: item.name,
        startDate: item.startDate,
        endDate: item.endDate,
        location: item.location,
        imageUrl: httpsUrlOrNull(item.imageUrl) ?? undefined,
        campus: item.campus,
        createdBy: { name: item.createdByName },
        ticketUrl: httpsUrlOrNull(item.ticketUrl),
        status: item.status ?? ('approved' as const),
        source: item.source,
        description: item.description ?? null,
        tags: item.tags ?? null,
        category: item.category ?? null,
        infoUrl: httpsUrlOrNull(item.infoUrl),
        isFree: item.isFree ?? null,
        isAllDay: item.isAllDay ?? false,
        instagramUrl: httpsUrlOrNull(item.instagramUrl),
        ageRating: item.ageRating ?? null,
      };

      if (existing) {
        // Sem mudança, sem escrita: cada escrita re-executa a lista de todo mundo do campus.
        if (sameFields(existing, payload)) {
          unchanged += 1;
          continue;
        }
        await ctx.db.patch(existing._id, { ...payload, updatedAt: now });
        updated += 1;
      } else {
        await ctx.db.insert('events', {
          ...payload,
          createdAt: now,
          updatedAt: now,
        });
        inserted += 1;
      }
    }

    return { inserted, updated, unchanged };
  },
});

// ---------- moderação (rota /admin/events) ----------
//
// TRANSIÇÃO Supabase → Convex: eventos que vêm do Supabase (Cheers, UFSC e os
// cadastrados no app antigo) chegam aqui espelhados pela Edge Function
// `events-admin`, com `externalId` e o status decidido lá — a moderação deles
// continua no Supabase. Esta rota modera só o que nasceu no Convex (eventos
// criados no app novo, sem `externalId`).

export const listPendingForModeration = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query('events')
      // Só os sem externalId: espelhados pendentes acumulados não escondem os do app.
      .withIndex('by_status_external_created', (q) =>
        q.eq('status', 'pending').eq('externalId', undefined)
      )
      .take(200);
    return await Promise.all(
      rows.map(async (doc) => ({
        id: doc._id,
        name: doc.name,
        startDate: doc.startDate,
        endDate: doc.endDate,
        location: doc.location,
        campus: doc.campus,
        category: doc.category ?? null,
        description: doc.description ?? null,
        imageUrl: doc.imageStorageId ? await ctx.storage.getUrl(doc.imageStorageId) : null,
        createdBy: doc.createdBy.name,
        createdByUserId: doc.createdByUserId ?? null,
        ticketUrl: doc.ticketUrl ?? null,
        createdAt: new Date(doc.createdAt).toISOString(),
      }))
    );
  },
});

export const setModerationStatus = internalMutation({
  args: {
    ids: v.array(v.string()),
    status: v.union(v.literal('approved'), v.literal('rejected')),
  },
  handler: async (ctx, args) => {
    const updated: { id: string; name: string }[] = [];
    const skipped: { id: string; reason: string }[] = [];
    for (const raw of args.ids) {
      const id = ctx.db.normalizeId('events', raw);
      const doc = id ? await ctx.db.get(id) : null;
      if (!id || !doc) {
        skipped.push({ id: raw, reason: 'não encontrado' });
      } else if (doc.externalId) {
        skipped.push({ id: raw, reason: 'espelhado do Supabase: modere pela events-admin' });
      } else {
        // Recusado não volta: a imagem sai do storage na hora.
        if (args.status === 'rejected' && doc.imageStorageId) {
          await releaseUpload(ctx, doc.imageStorageId);
        }
        await ctx.db.patch(id, {
          status: args.status,
          ...(args.status === 'rejected' ? { imageStorageId: undefined } : {}),
          updatedAt: Date.now(),
        });
        updated.push({ id: raw, name: doc.name });
      }
    }
    return { updated, skipped };
  },
});

/**
 * Quem criou o evento pode apagá-lo (pendente, aprovado ou recusado). Some das listas na
 * hora; presenças e contadores saem em lotes logo depois. Eventos dos pipelines não têm
 * dono e não passam por aqui.
 */
export const removeUserEvent = mutation({
  args: { eventId: v.id('events') },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const event = await ctx.db.get(args.eventId);
    if (!event || event.source !== 'user' || event.createdByUserId !== user._id) fail('FORBIDDEN');
    if (event!.imageStorageId) await releaseUpload(ctx, event!.imageStorageId);
    await ctx.db.delete(args.eventId);
    await ctx.scheduler.runAfter(0, internal.events.purgeRemovedEvent, { eventId: args.eventId });
  },
});

const PURGE_BATCH = 200;

/** Presenças e contadores de um evento apagado, em lotes (um evento cheio tem milhares). */
export const purgeRemovedEvent = internalMutation({
  args: { eventId: v.id('events') },
  handler: async (ctx, args) => {
    const attendees = await ctx.db
      .query('eventAttendees')
      .withIndex('by_event_created', (q) => q.eq('eventId', args.eventId))
      .take(PURGE_BATCH);
    const counts = await ctx.db
      .query('eventAttendanceCounts')
      .withIndex('by_event_course', (q) => q.eq('eventId', args.eventId))
      .take(PURGE_BATCH);
    await Promise.all([...attendees, ...counts].map((row) => ctx.db.delete(row._id)));
    if (attendees.length === PURGE_BATCH || counts.length === PURGE_BATCH) {
      await ctx.scheduler.runAfter(0, internal.events.purgeRemovedEvent, args);
    }
  },
});

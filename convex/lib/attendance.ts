import type { MutationCtx, QueryCtx } from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';

type DbCtx = QueryCtx | MutationCtx;

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const HAS_OFFSET = /(Z|[+-]\d{2}:?\d{2})$/i;
/** Eventos são em SC: data ou hora sem fuso vale no horário de Brasília (o servidor roda em UTC). */
const LOCAL_OFFSET = '-03:00';

/** Dias depois do fim do evento até a lista de presença ser apagada. */
export const ATTENDANCE_RETENTION_MS = 3 * DAY_MS;

/**
 * Fim do evento em ms. Datas sem hora ("2026-11-28") valem até o fim do dia em Brasília;
 * sem data válida, usa o início + 1 dia.
 */
export function eventEndsAt(event: Pick<Doc<'events'>, 'startDate' | 'endDate'>) {
  const parse = (raw: string) => {
    const value = raw.trim();
    const normalized = DATE_ONLY.test(value)
      ? `${value}T23:59:59${LOCAL_OFFSET}`
      : HAS_OFFSET.test(value)
        ? value
        : `${value}${LOCAL_OFFSET}`;
    const ms = Date.parse(normalized);
    return Number.isNaN(ms) ? null : ms;
  };
  const end = parse(event.endDate);
  if (end !== null) return end;
  const start = parse(event.startDate);
  return start !== null ? start + DAY_MS : 0;
}

export async function getAttendanceCount(
  ctx: DbCtx,
  eventId: Id<'events'>,
  courseCode: string | undefined
) {
  const row = await ctx.db
    .query('eventAttendanceCounts')
    .withIndex('by_event_course', (q) => q.eq('eventId', eventId).eq('courseCode', courseCode))
    .unique();
  return row?.count ?? 0;
}

async function bumpCount(
  ctx: MutationCtx,
  eventId: Id<'events'>,
  courseCode: string | undefined,
  delta: number
) {
  const row = await ctx.db
    .query('eventAttendanceCounts')
    .withIndex('by_event_course', (q) => q.eq('eventId', eventId).eq('courseCode', courseCode))
    .unique();
  if (row) {
    await ctx.db.patch(row._id, { count: Math.max(0, row.count + delta) });
  } else if (delta > 0) {
    await ctx.db.insert('eventAttendanceCounts', { eventId, courseCode, count: delta });
  }
}

/** Soma no total do evento e no contador do curso (quando a pessoa tem curso). */
export async function bumpAttendance(
  ctx: MutationCtx,
  eventId: Id<'events'>,
  courseCode: string | undefined,
  delta: number
) {
  await bumpCount(ctx, eventId, undefined, delta);
  if (courseCode) await bumpCount(ctx, eventId, courseCode, delta);
}

/** Cancela uma presença: apaga a linha e desconta dos contadores. */
export async function removeAttendee(ctx: MutationCtx, row: Doc<'eventAttendees'>) {
  await ctx.db.delete(row._id);
  await bumpAttendance(ctx, row.eventId, row.courseCode, -1);
}

/**
 * Zera os contadores do evento (total e por curso). Usado quando a lista está vazia: sem
 * linhas, qualquer total que sobrou é de uma lista já apagada.
 */
export async function resetAttendanceCounts(ctx: MutationCtx, eventId: Id<'events'>) {
  const counts = await ctx.db
    .query('eventAttendanceCounts')
    .withIndex('by_event_course', (q) => q.eq('eventId', eventId))
    .take(1000);
  await Promise.all(counts.map((c) => ctx.db.delete(c._id)));
}

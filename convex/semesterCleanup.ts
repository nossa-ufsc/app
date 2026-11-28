import { internalMutation, type MutationCtx } from './_generated/server';
import { deletePostRevisions } from './posts';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { postStorageIds, releaseUpload } from './lib/uploads';

/**
 * Salas de matéria vivem só durante o semestre. Depois que ele acaba (fim das
 * aulas ou da recuperação, pelo calendário acadêmico, mais uma folga), apagamos
 * os posts da sala com tudo o que depende deles e as datas compartilhadas da
 * turma. O fórum geral não é afetado.
 */

/** Dias depois do fim do semestre antes de apagar (notas, recuperação atrasada). */
const GRACE_DAYS = 14;
/**
 * Linhas apagadas por execução. Um post popular pode ter milhares de comentários e
 * votos: o trabalho é fatiado e a mutation se reagenda, sem estourar o limite de uma
 * transação (e sem travar a limpeza para sempre).
 */
const DELETE_BUDGET = 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 20262 → "2026.2", o formato da tabela `academicCalendars`. */
const toSemesterKey = (semester: number) => `${Math.floor(semester / 10)}.${semester % 10}`;

/** Quando o conteúdo do semestre pode ser apagado (ms). */
async function purgeAfter(ctx: MutationCtx, semester: number) {
  const calendars = await ctx.db
    .query('academicCalendars')
    .withIndex('by_semester_campus', (q) => q.eq('semester', toSemesterKey(semester)))
    .collect();

  const ends = calendars.flatMap((c) => [c.endDate, c.recoveryEnd]).filter(Boolean) as string[];
  let end: number;
  if (ends.length > 0) {
    // O último campus a terminar decide, para não apagar a sala de ninguém antes da hora.
    end = Math.max(...ends.map((date) => Date.parse(`${date}T23:59:59-03:00`)));
  } else {
    // Sem calendário publicado: 1º semestre até 31/jul, 2º até 31/dez.
    const year = Math.floor(semester / 10);
    end = semester % 10 === 1 ? Date.UTC(year, 6, 31, 23, 59) : Date.UTC(year, 11, 31, 23, 59);
  }
  return end + GRACE_DAYS * DAY_MS;
}

/** Orçamento de exclusões da execução atual. */
class Budget {
  constructor(public left: number) {}
  get spent() {
    return this.left <= 0;
  }
}

/** Apaga até o orçamento; `true` se não sobrou nada daquele alvo. */
async function deleteVotesAndReports(
  ctx: MutationCtx,
  budget: Budget,
  targetType: 'post' | 'comment',
  targetId: string
) {
  for (const table of ['votes', 'reports'] as const) {
    const rows = await ctx.db
      .query(table)
      .withIndex('by_target', (q) => q.eq('targetType', targetType).eq('targetId', targetId))
      .take(budget.left + 1);
    const batch = rows.slice(0, budget.left);
    await Promise.all(batch.map((row) => ctx.db.delete(row._id)));
    budget.left -= batch.length;
    if (rows.length > batch.length) return false;
  }
  return true;
}

/** Apaga o post e tudo o que depende dele, aos poucos. `true` quando o post saiu. */
async function deletePost(ctx: MutationCtx, budget: Budget, post: Doc<'posts'>) {
  while (!budget.spent) {
    const comments = await ctx.db
      .query('comments')
      .withIndex('by_post_created', (q) => q.eq('postId', post._id))
      .take(50);
    if (comments.length === 0) break;
    for (const comment of comments) {
      if (!(await deleteVotesAndReports(ctx, budget, 'comment', comment._id))) return false;
      if (budget.spent) return false;
      await ctx.db.delete(comment._id);
      budget.left -= 1;
    }
  }
  if (budget.spent) return false;

  if (!(await deleteVotesAndReports(ctx, budget, 'post', post._id))) return false;
  const notifications = await ctx.db
    .query('notifications')
    .withIndex('by_post', (q) => q.eq('postId', post._id))
    .take(budget.left + 1);
  const notificationBatch = notifications.slice(0, budget.left);
  await Promise.all(notificationBatch.map((row) => ctx.db.delete(row._id)));
  budget.left -= notificationBatch.length;
  if (notifications.length > notificationBatch.length || budget.spent) return false;

  const saves = await ctx.db
    .query('savedPosts')
    .withIndex('by_post', (q) => q.eq('postId', post._id))
    .take(budget.left + 1);
  const batch = saves.slice(0, budget.left);
  await Promise.all(batch.map((row) => ctx.db.delete(row._id)));
  budget.left -= batch.length;
  if (saves.length > batch.length || budget.spent) return false;

  // Histórico de edição: no máximo algumas dezenas de linhas por post.
  budget.left -= await deletePostRevisions(ctx, post._id);
  for (const storageId of postStorageIds(post)) await releaseUpload(ctx, storageId);
  await ctx.db.delete(post._id);
  budget.left -= 1;
  return true;
}

async function deleteDeadline(ctx: MutationCtx, budget: Budget, deadlineId: Id<'sharedDeadlines'>) {
  const notifications = await ctx.db
    .query('notifications')
    .withIndex('by_deadline', (q) => q.eq('deadlineId', deadlineId))
    .take(budget.left + 1);
  const notificationBatch = notifications.slice(0, budget.left);
  await Promise.all(notificationBatch.map((row) => ctx.db.delete(row._id)));
  budget.left -= notificationBatch.length;
  if (notifications.length > notificationBatch.length || budget.spent) return false;

  const confirmations = await ctx.db
    .query('sharedDeadlineConfirmations')
    .withIndex('by_deadline_user', (q) => q.eq('deadlineId', deadlineId))
    .take(budget.left + 1);
  const batch = confirmations.slice(0, budget.left);
  await Promise.all(batch.map((row) => ctx.db.delete(row._id)));
  budget.left -= batch.length;
  if (confirmations.length > batch.length || budget.spent) return false;
  await ctx.db.delete(deadlineId);
  budget.left -= 1;
  return true;
}

/** Sugestão de pesos: denúncias, quem usa e o documento. `true` quando saiu. */
async function deleteGradeScheme(ctx: MutationCtx, budget: Budget, schemeId: Id<'gradeSchemes'>) {
  const reports = await ctx.db
    .query('reports')
    .withIndex('by_target', (q) => q.eq('targetType', 'gradeScheme').eq('targetId', schemeId))
    .take(budget.left + 1);
  const reportBatch = reports.slice(0, budget.left);
  await Promise.all(reportBatch.map((row) => ctx.db.delete(row._id)));
  budget.left -= reportBatch.length;
  if (reports.length > reportBatch.length || budget.spent) return false;

  const adoptions = await ctx.db
    .query('gradeSchemeAdoptions')
    .withIndex('by_scheme_user', (q) => q.eq('schemeId', schemeId))
    .take(budget.left + 1);
  const batch = adoptions.slice(0, budget.left);
  await Promise.all(batch.map((row) => ctx.db.delete(row._id)));
  budget.left -= batch.length;
  if (adoptions.length > batch.length || budget.spent) return false;
  await ctx.db.delete(schemeId);
  budget.left -= 1;
  return true;
}

/**
 * Apaga um lote do semestre mais antigo que já pode sair e se reagenda enquanto
 * houver o que apagar. Roda pelo cron diário.
 */
export const purgeEndedSemesters = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const budget = new Budget(DELETE_BUDGET);

    // Índice ordenado por semestre: o primeiro post de sala é o do semestre mais antigo.
    const oldestPost = await ctx.db
      .query('posts')
      .withIndex('by_scope_semester', (q) => q.eq('scope', 'subject'))
      .first();
    if (oldestPost?.semester && now > (await purgeAfter(ctx, oldestPost.semester))) {
      const semester = oldestPost.semester;
      const posts = await ctx.db
        .query('posts')
        .withIndex('by_scope_semester', (q) => q.eq('scope', 'subject').eq('semester', semester))
        .take(20);
      for (const post of posts) {
        if (!(await deletePost(ctx, budget, post))) break;
      }
    }

    const oldestDeadline = await ctx.db.query('sharedDeadlines').withIndex('by_semester').first();
    if (!budget.spent && oldestDeadline && now > (await purgeAfter(ctx, oldestDeadline.semester))) {
      const semester = oldestDeadline.semester;
      const deadlines = await ctx.db
        .query('sharedDeadlines')
        .withIndex('by_semester', (q) => q.eq('semester', semester))
        .take(50);
      for (const deadline of deadlines) {
        if (!(await deleteDeadline(ctx, budget, deadline._id))) break;
      }
    }

    const oldestScheme = await ctx.db.query('gradeSchemes').withIndex('by_semester').first();
    if (!budget.spent && oldestScheme && now > (await purgeAfter(ctx, oldestScheme.semester))) {
      const semester = oldestScheme.semester;
      const schemes = await ctx.db
        .query('gradeSchemes')
        .withIndex('by_semester', (q) => q.eq('semester', semester))
        .take(50);
      for (const scheme of schemes) {
        if (!(await deleteGradeScheme(ctx, budget, scheme._id))) break;
      }
    }

    const deleted = DELETE_BUDGET - budget.left;
    if (deleted > 0) {
      await ctx.scheduler.runAfter(0, internal.semesterCleanup.purgeEndedSemesters, {});
    }
    return { deleted };
  },
});

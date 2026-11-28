import { v } from 'convex/values';
import {
  action,
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { getCurrentUser, requireCurrentUser } from './lib/auth';
import {
  assertCanPublish,
  fail,
  getBlockedIds,
  getEnrollment,
  isBlockedEitherWay,
} from './lib/community';
import { consumeModerationBudget, consumeRateLimit } from './lib/rateLimit';
import { moderateText, type ModerationResult } from './moderation';

/**
 * Sugestões de pesos da turma. Quando o Moodle não tem os pesos de uma matéria, quem
 * monta os seus pode sugerir pra turma; os outros veem as sugestões (anônimas, ordenadas
 * por quantas pessoas usam) e podem copiar. Só nomes e pesos: notas nunca saem do aparelho.
 *
 * Semestre e turma vêm sempre da matrícula no servidor, e toda operação confere que é a
 * mesma turma da sugestão (a matrícula sem turma, de matéria sem horário, não participa).
 */

const MAX_ITEMS = 20;
const NAME_MAX = 40;
const LIST_SCAN = 50;
const LIST_LIMIT = 5;

const itemsValidator = v.array(v.object({ name: v.string(), weight: v.number() }));

type DbCtx = QueryCtx | MutationCtx;

const normalizeName = (value: string) =>
  value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

const LINK_PATTERN = /(https?:|www\.|\b[a-z0-9-]+\.(com|br|net|org|io|me|ly|gg|app)\b)/i;

/** Valida, limpa e normaliza os pesos pra somar 100 (décimos). Devolve também o fingerprint. */
export function normalizeSchemeItems(raw: { name: string; weight: number }[]) {
  if (raw.length < 1 || raw.length > MAX_ITEMS) fail('SCHEME_ITEMS');
  const cleaned = raw.map((item) => {
    const name = item.name.replace(/\s+/g, ' ').trim();
    if (name.length < 1 || name.length > NAME_MAX) fail('SCHEME_NAME');
    if (/[\r\n]/.test(item.name) || LINK_PATTERN.test(name)) fail('SCHEME_NAME');
    if (!Number.isFinite(item.weight) || item.weight <= 0 || item.weight > 1000)
      fail('SCHEME_WEIGHT');
    return { name, weight: item.weight };
  });
  const total = cleaned.reduce((acc, item) => acc + item.weight, 0);
  const items = cleaned.map((item) => ({
    name: item.name,
    weight: Math.round((item.weight / total) * 1000) / 10,
  }));
  // Peso tão pequeno que some no arredondamento não serve pra ninguém.
  if (items.some((item) => item.weight <= 0)) fail('SCHEME_WEIGHT');
  const fingerprint = items
    .map((item) => `${normalizeName(item.name)}=${item.weight.toFixed(1)}`)
    .sort()
    .join('|');
  return { items, fingerprint };
}

/**
 * Semestre mais recente importado do CAGR. As matrículas antigas só somem com a limpeza
 * do fim de semestre, então "semestre atual" é o maior que a pessoa tem.
 */
async function latestSemester(ctx: DbCtx, userId: Id<'users'>) {
  const latest = await ctx.db
    .query('enrollments')
    .withIndex('by_user_semester', (q) => q.eq('userId', userId))
    .order('desc')
    .first();
  return latest?.semester ?? null;
}

/** Matrícula com turma na matéria, no semestre atual da pessoa; ou null. */
async function currentClass(ctx: DbCtx, userId: Id<'users'>, subjectCode: string) {
  const semester = await latestSemester(ctx, userId);
  if (semester === null) return null;
  const enrollment = await getEnrollment(ctx, userId, subjectCode, semester);
  if (!enrollment || !enrollment.classGroup) return null;
  return enrollment;
}

/** A pessoa está na mesma turma da sugestão, no semestre atual dela. */
export async function inSameClass(
  ctx: DbCtx,
  userId: Id<'users'>,
  scheme: Pick<Doc<'gradeSchemes'>, 'subjectCode' | 'semester' | 'classGroup'>
) {
  if ((await latestSemester(ctx, userId)) !== scheme.semester) return false;
  const enrollment = await getEnrollment(ctx, userId, scheme.subjectCode, scheme.semester);
  return Boolean(
    enrollment && enrollment.classGroup && enrollment.classGroup === scheme.classGroup
  );
}

/** Sugestões da pessoa naquela turma com um status (índice com status: sem varrer as apagadas). */
function ownSchemes(
  ctx: DbCtx,
  userId: Id<'users'>,
  where: { subjectCode: string; semester: number; classGroup: string },
  status: Doc<'gradeSchemes'>['status']
) {
  return ctx.db
    .query('gradeSchemes')
    .withIndex('by_creator_class_status', (q) =>
      q
        .eq('createdBy', userId)
        .eq('subjectCode', where.subjectCode)
        .eq('semester', where.semester)
        .eq('classGroup', where.classGroup)
        .eq('status', status)
    )
    .take(20);
}

/** Tira do ar as sugestões ativas da pessoa na turma (menos `keep`). */
export async function retireOwnActive(
  ctx: MutationCtx,
  userId: Id<'users'>,
  where: { subjectCode: string; semester: number; classGroup: string },
  keep?: Id<'gradeSchemes'>
) {
  const now = Date.now();
  for (const old of await ownSchemes(ctx, userId, where, 'active')) {
    if (old._id !== keep) await ctx.db.patch(old._id, { status: 'deleted', updatedAt: now });
  }
}

/** Sugestão que a pessoa pode ver e usar: ativa, da turma dela, de autor não bloqueado nem suspenso. */
async function usableBy(ctx: DbCtx, user: Doc<'users'>, scheme: Doc<'gradeSchemes'> | null) {
  if (!scheme || scheme.status !== 'active') return false;
  if (!(await inSameClass(ctx, user._id, scheme))) return false;
  if (scheme.createdBy === user._id) return true;
  const author = await ctx.db.get(scheme.createdBy);
  if (!author || author.suspendedAt) return false;
  return !(await isBlockedEitherWay(ctx, user._id, scheme.createdBy));
}

/** Troca a sugestão que a pessoa usa naquela turma (uma por vez), acertando os contadores. */
async function setAdoption(ctx: MutationCtx, userId: Id<'users'>, scheme: Doc<'gradeSchemes'>) {
  const existing = await ctx.db
    .query('gradeSchemeAdoptions')
    .withIndex('by_user_class', (q) =>
      q
        .eq('userId', userId)
        .eq('subjectCode', scheme.subjectCode)
        .eq('semester', scheme.semester)
        .eq('classGroup', scheme.classGroup)
    )
    .first();
  if (existing?.schemeId === scheme._id) return;
  if (existing) await dropAdoption(ctx, existing);
  await ctx.db.insert('gradeSchemeAdoptions', {
    schemeId: scheme._id,
    userId,
    subjectCode: scheme.subjectCode,
    semester: scheme.semester,
    classGroup: scheme.classGroup,
    createdAt: Date.now(),
  });
  const fresh = await ctx.db.get(scheme._id);
  if (fresh) await ctx.db.patch(fresh._id, { adoptionsCount: fresh.adoptionsCount + 1 });
}

export async function dropAdoption(ctx: MutationCtx, adoption: Doc<'gradeSchemeAdoptions'>) {
  await ctx.db.delete(adoption._id);
  const scheme = await ctx.db.get(adoption.schemeId);
  if (scheme) {
    await ctx.db.patch(scheme._id, { adoptionsCount: Math.max(0, scheme.adoptionsCount - 1) });
  }
}

/** Sugestões da turma do leitor (sem as dele) e a sugestão dele, se tiver. */
export const listForSubject = query({
  args: { subjectCode: v.string() },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return null;
    const enrollment = await currentClass(ctx, viewer._id, args.subjectCode);
    if (!enrollment) return null;

    const [candidates, blocked, adoption, mine] = await Promise.all([
      ctx.db
        .query('gradeSchemes')
        .withIndex('by_class_status_adoptions', (q) =>
          q
            .eq('subjectCode', enrollment.subjectCode)
            .eq('semester', enrollment.semester)
            .eq('classGroup', enrollment.classGroup)
            .eq('status', 'active')
        )
        .order('desc')
        .take(LIST_SCAN),
      getBlockedIds(ctx, viewer._id),
      ctx.db
        .query('gradeSchemeAdoptions')
        .withIndex('by_user_class', (q) =>
          q
            .eq('userId', viewer._id)
            .eq('subjectCode', enrollment.subjectCode)
            .eq('semester', enrollment.semester)
            .eq('classGroup', enrollment.classGroup)
        )
        .first(),
      ctx.db
        .query('gradeSchemes')
        .withIndex('by_creator_class', (q) =>
          q
            .eq('createdBy', viewer._id)
            .eq('subjectCode', enrollment.subjectCode)
            .eq('semester', enrollment.semester)
            .eq('classGroup', enrollment.classGroup)
        )
        .order('desc')
        .take(10),
    ]);

    const visible: Doc<'gradeSchemes'>[] = [];
    for (const scheme of candidates) {
      if (visible.length >= LIST_LIMIT) break;
      if (scheme.createdBy === viewer._id || blocked.has(scheme.createdBy)) continue;
      const author = await ctx.db.get(scheme.createdBy);
      if (!author || author.suspendedAt) continue;
      visible.push(scheme);
    }
    const myScheme = mine.find((s) => s.status !== 'deleted') ?? null;

    return {
      schemes: visible.map((scheme) => ({
        _id: scheme._id,
        items: scheme.items,
        adoptionsCount: scheme.adoptionsCount,
        adoptedByMe: adoption?.schemeId === scheme._id,
      })),
      myScheme: myScheme
        ? {
            _id: myScheme._id,
            items: myScheme.items,
            status: myScheme.status,
            adoptionsCount: myScheme.adoptionsCount,
          }
        : null,
    };
  },
});

type SharePrep =
  | { kind: 'adopted'; schemeId: Id<'gradeSchemes'>; own: boolean }
  | {
      kind: 'moderate';
      createdBy: Id<'users'>;
      subjectCode: string;
      semester: number;
      classGroup: string;
      items: { name: string; weight: number }[];
      fingerprint: string;
    };

/** Sugestão igual já visível pra pessoa (dela ou de outra pessoa). */
async function findSame(
  ctx: MutationCtx,
  user: Doc<'users'>,
  where: { subjectCode: string; semester: number; classGroup: string; fingerprint: string }
) {
  const same = await ctx.db
    .query('gradeSchemes')
    .withIndex('by_class_status_fingerprint', (q) =>
      q
        .eq('subjectCode', where.subjectCode)
        .eq('semester', where.semester)
        .eq('classGroup', where.classGroup)
        .eq('status', 'active')
        .eq('fingerprint', where.fingerprint)
    )
    .take(5);
  for (const scheme of same) {
    if (await usableBy(ctx, user, scheme)) return scheme;
  }
  return null;
}

/** Valida e gasta as fichas antes da IA. Igual a uma que já existe: vira uso dela, sem IA. */
export const beginShare = internalMutation({
  args: { subjectCode: v.string(), items: itemsValidator },
  handler: async (ctx, args): Promise<SharePrep> => {
    const user = await requireCurrentUser(ctx);
    assertCanPublish(user);
    const enrollment = await currentClass(ctx, user._id, args.subjectCode);
    if (!enrollment) return fail('NOT_ENROLLED');
    const { items, fingerprint } = normalizeSchemeItems(args.items);
    const where = {
      subjectCode: enrollment.subjectCode,
      semester: enrollment.semester,
      classGroup: enrollment.classGroup,
      fingerprint,
    };
    // Sugestão oculta por denúncia espera a moderação: não dá pra pôr outra no lugar.
    if ((await ownSchemes(ctx, user._id, where, 'hidden_by_reports')).length > 0)
      return fail('SCHEME_UNDER_REVIEW');

    const same = await findSame(ctx, user, where);
    if (same) {
      await consumeRateLimit(ctx, 'gradeSchemeAdopt', user._id);
      // Passou a usar a de outra pessoa: a própria, se tinha, sai do ar.
      if (same.createdBy !== user._id) await retireOwnActive(ctx, user._id, where);
      await setAdoption(ctx, user._id, same);
      return { kind: 'adopted', schemeId: same._id, own: same.createdBy === user._id };
    }

    await consumeModerationBudget(ctx, user._id, 'gradeScheme');
    return { kind: 'moderate', createdBy: user._id, ...where, items };
  },
});

export const insertScheme = internalMutation({
  args: {
    createdBy: v.id('users'),
    subjectCode: v.string(),
    semester: v.number(),
    classGroup: v.string(),
    items: itemsValidator,
    fingerprint: v.string(),
  },
  handler: async (
    ctx,
    args
  ): Promise<{ schemeId: Id<'gradeSchemes'>; existing: boolean; own: boolean }> => {
    const user = await ctx.db.get(args.createdBy);
    // Suspensa ou excluindo a conta enquanto a IA olhava: não grava nada.
    if (!user || user.suspendedAt) return fail('ACCOUNT_SUSPENDED');
    if (!(await inSameClass(ctx, user._id, args))) return fail('NOT_ENROLLED');
    // Alguém mandou a mesma enquanto a IA olhava.
    const same = await findSame(ctx, user, args);
    if (same) {
      if (same.createdBy !== user._id) await retireOwnActive(ctx, user._id, args);
      await setAdoption(ctx, user._id, same);
      return { schemeId: same._id, existing: true, own: same.createdBy === user._id };
    }
    // A sugestão anterior da pessoa nessa turma sai (a oculta por denúncia fica como está, pra moderação).
    await retireOwnActive(ctx, user._id, args);
    const now = Date.now();
    const id = await ctx.db.insert('gradeSchemes', {
      ...args,
      adoptionsCount: 0,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });
    const scheme = await ctx.db.get(id);
    if (scheme) await setAdoption(ctx, args.createdBy, scheme);
    return { schemeId: id, existing: false, own: true };
  },
});

export const shareGradeScheme = action({
  args: { subjectCode: v.string(), items: itemsValidator },
  handler: async (
    ctx,
    args
  ): Promise<
    | { ok: true; schemeId: Id<'gradeSchemes'>; existing: boolean; own: boolean }
    | { ok: false; moderation: ModerationResult }
  > => {
    const prepared: SharePrep = await ctx.runMutation(internal.gradeSchemes.beginShare, args);
    if (prepared.kind === 'adopted')
      return { ok: true, schemeId: prepared.schemeId, existing: true, own: prepared.own };
    const verdict = await moderateText(prepared.items.map((item) => item.name).join('\n'));
    if (!verdict.allowed) return { ok: false, moderation: verdict };
    const { kind: _kind, ...insert } = prepared;
    const inserted: { schemeId: Id<'gradeSchemes'>; existing: boolean; own: boolean } =
      await ctx.runMutation(internal.gradeSchemes.insertScheme, insert);
    return { ok: true, ...inserted };
  },
});

/** Usar a sugestão de alguém da turma (troca a que a pessoa usava antes). */
export const adoptGradeScheme = mutation({
  args: { schemeId: v.id('gradeSchemes') },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const scheme = await ctx.db.get(args.schemeId);
    if (!(await usableBy(ctx, user, scheme))) return fail('NOT_FOUND');
    await consumeRateLimit(ctx, 'gradeSchemeAdopt', user._id);
    await setAdoption(ctx, user._id, scheme!);
    return { ok: true };
  },
});

/** O autor tira a própria sugestão do ar. */
export const removeGradeScheme = mutation({
  args: { schemeId: v.id('gradeSchemes') },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const scheme = await ctx.db.get(args.schemeId);
    if (!scheme || scheme.createdBy !== user._id) return fail('FORBIDDEN');
    if (scheme.status !== 'active') return { ok: true };
    await ctx.db.patch(scheme._id, { status: 'deleted', updatedAt: Date.now() });
    const own = await ctx.db
      .query('gradeSchemeAdoptions')
      .withIndex('by_scheme_user', (q) => q.eq('schemeId', scheme._id).eq('userId', user._id))
      .first();
    if (own) await dropAdoption(ctx, own);
    return { ok: true };
  },
});

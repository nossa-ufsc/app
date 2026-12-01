import { ConvexError, v } from 'convex/values';
import { internalMutation, internalQuery, mutation, query } from './_generated/server';
import type { MutationCtx, QueryCtx } from './_generated/server';
import { internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import { campusValidator, courseOfferingInputValidator } from './validators';
import { sameData } from './lib/sameData';
import { requireCurrentUser } from './lib/auth';
import { consumeRateLimit } from './lib/rateLimit';

/**
 * Catálogo de turmas (tabela `courseOfferings`), alimentado pelo pipeline nossa-ufsc/turmas-ufsc
 * via POST /ingest/course-catalog. Dado público do CAGR: as queries não exigem login.
 */

const SEARCH_LIMIT = 40;
const RESOLVE_MAX_ITEMS = 30;
const RESOLVE_MAX_CANDIDATES = 40;
const UPSERT_MAX = 500;
/** Abaixo do teto de 8192 itens por array dos argumentos do Convex. */
const FINALIZE_MAX_KEYS = 8_000;
const PURGE_BATCH = 500;
/** Teto de disciplinas que o app pode declarar por semestre (anti-spoofing das salas). */
const ENROLL_MAX_SUBJECTS = 15;
/**
 * Formato do que o servidor grava em `courseOfferings` (ex.: `searchText`). Subir o número
 * quando isso mudar: os hashes guardados deixam de valer e o próximo envio é completo.
 */
const CATALOG_FORMAT = 1;
/**
 * Envio em andamento: o hash vira `pending:<syncId>` e o banco não corresponde a hash nenhum.
 * Só o envio dono do `syncId` grava; outro `begin` no meio tira a vez do anterior.
 */
const pendingHash = (syncId: string) => `pending:${syncId}`;
const isPending = (hash: string) => hash.startsWith('pending:');
/** Teto de remoções de um envio só da diferença (o pipeline usa o mesmo número). */
const DELTA_MAX_REMOVED = 50;

const normalize = (text: string) =>
  text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

const offeringKey = (o: { subjectCode: string; classGroup: string }) =>
  `${o.subjectCode}-${o.classGroup}`;

const toPublic = (doc: Doc<'courseOfferings'>) => ({
  subjectCode: doc.subjectCode,
  classGroup: doc.classGroup,
  subjectName: doc.subjectName,
  weeklyClassCount: doc.weeklyClassCount,
  professors: doc.professors,
  schedule: doc.schedule,
});

export type CourseOffering = ReturnType<typeof toPublic>;

/** Semestre corrente pela data de Brasília (ago–dez = .2, fev–jul = .1, jan = .2 anterior). */
function currentSemester(now: number) {
  const [year, month] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' })
    .format(now)
    .split('-')
    .map(Number);
  if (month >= 8) return year * 10 + 2;
  if (month >= 2) return year * 10 + 1;
  return (year - 1) * 10 + 2;
}

const nextSemester = (semester: number) =>
  semester % 10 === 1 ? semester + 1 : (Math.floor(semester / 10) + 1) * 10 + 1;

const previousSemester = (semester: number) =>
  semester % 10 === 2 ? semester - 1 : (Math.floor(semester / 10) - 1) * 10 + 2;

/**
 * Busca do "Adicionar disciplina": por código ("INE54", "INE5402") ou por nome/professor
 * ("calculo", "zatelli"). Devolve uma linha por turma.
 */
export const search = query({
  args: { semester: v.number(), campus: campusValidator, query: v.string() },
  handler: async (ctx, { semester, campus, query: raw }) => {
    const text = normalize(raw.slice(0, 80));
    if (text.length < 2) return [];

    // "INE5402", "ine54" ou "INE5402-01208A" (como aparece no Moodle e no CAGR).
    const compact = text.replace(/[\s-]/g, '').toUpperCase();
    if (/^[A-Z]{3}\d[A-Z0-9]*$/.test(compact)) {
      const docs = await ctx.db
        .query('courseOfferings')
        .withIndex('by_semester_campus_code', (q) =>
          q
            .eq('semester', semester)
            .eq('campus', campus)
            .gte('subjectCode', compact.slice(0, 7))
            .lt('subjectCode', `${compact.slice(0, 7)}￿`)
        )
        .take(SEARCH_LIMIT);
      return docs.map(toPublic);
    }

    const docs = await ctx.db
      .query('courseOfferings')
      .withSearchIndex('search_offerings', (q) =>
        q.search('searchText', text).eq('semester', semester).eq('campus', campus)
      )
      .take(SEARCH_LIMIT);
    return docs.map(toPublic);
  },
});

/**
 * Resolve de uma vez as disciplinas que vieram do Moodle (código + turma, quando se sabe).
 * Sem turma, ou com turma desconhecida, devolve todas as turmas da disciplina no semestre
 * como candidatas.
 */
export const resolveBatch = query({
  args: {
    semester: v.number(),
    items: v.array(v.object({ subjectCode: v.string(), classGroup: v.optional(v.string()) })),
  },
  handler: async (ctx, { semester, items }) => {
    if (items.length > RESOLVE_MAX_ITEMS) {
      throw new ConvexError(`no máximo ${RESOLVE_MAX_ITEMS} disciplinas por vez`);
    }
    return await Promise.all(
      items.map(async (item) => {
        const subjectCode = item.subjectCode.trim().toUpperCase();
        const classGroup = item.classGroup?.trim().toUpperCase();
        const exact = classGroup
          ? await ctx.db
              .query('courseOfferings')
              .withIndex('by_semester_code_group', (q) =>
                q
                  .eq('semester', semester)
                  .eq('subjectCode', subjectCode)
                  .eq('classGroup', classGroup)
              )
              .first()
          : null;
        if (exact) return { subjectCode, classGroup, match: toPublic(exact), candidates: [] };
        const candidates = await ctx.db
          .query('courseOfferings')
          .withIndex('by_semester_code_group', (q) =>
            q.eq('semester', semester).eq('subjectCode', subjectCode)
          )
          .take(RESOLVE_MAX_CANDIDATES);
        return {
          subjectCode,
          classGroup: classGroup ?? null,
          match: null,
          candidates: candidates.map(toPublic),
        };
      })
    );
  },
});

type CatalogScope = { semester: number; campus: Doc<'courseCatalogState'>['campus'] };

const getCatalogState = (ctx: QueryCtx, { semester, campus }: CatalogScope) =>
  ctx.db
    .query('courseCatalogState')
    .withIndex('by_semester_campus', (q) => q.eq('semester', semester).eq('campus', campus))
    .unique();

async function setCatalogState(
  ctx: MutationCtx,
  scope: CatalogScope,
  value: { hash: string; count: number } | null
) {
  const existing = await getCatalogState(ctx, scope);
  if (!value) {
    if (existing) await ctx.db.delete(existing._id);
    return;
  }
  const fields = { ...value, format: CATALOG_FORMAT, updatedAt: Date.now() };
  if (existing) await ctx.db.patch(existing._id, fields);
  else await ctx.db.insert('courseCatalogState', { ...scope, ...fields });
}

/**
 * Hash do último envio completo (action "status"). Lê um documento só: com ele o pipeline
 * decide se pula, manda só a diferença ou reenvia tudo.
 */
export const catalogStateFromPipeline = internalQuery({
  args: { semester: v.number(), campus: campusValidator },
  handler: async (ctx, scope) => {
    const state = await getCatalogState(ctx, scope);
    if (!state || state.format !== CATALOG_FORMAT || isPending(state.hash)) return null;
    return { hash: state.hash, count: state.count };
  },
});

/** Estado do envio `syncId`, ou erro se outro envio (ou um deploy de formato) tomou a vez. */
async function requireSync(ctx: MutationCtx, scope: CatalogScope, syncId: string) {
  const state = await getCatalogState(ctx, scope);
  if (!state || state.hash !== pendingHash(syncId) || state.format !== CATALOG_FORMAT) {
    throw new Error('envio substituído por outro ou formato mudou: recomece');
  }
  return state;
}

/**
 * Início de um envio (action "begin"). Com `baseHash` (envio só da diferença), só segue se o
 * banco estiver exatamente nesse estado; sem ele, é envio completo. Nos dois casos o estado
 * fica `pending` até o `commit`/`finalize` desse `syncId`, então um envio interrompido no meio
 * nunca é confundido com um catálogo em dia.
 */
export const beginSyncFromPipeline = internalMutation({
  args: {
    semester: v.number(),
    campus: campusValidator,
    syncId: v.string(),
    baseHash: v.optional(v.string()),
  },
  handler: async (ctx, { syncId, baseHash, ...scope }) => {
    const state = await getCatalogState(ctx, scope);
    if (baseHash === undefined) {
      await setCatalogState(ctx, scope, { hash: pendingHash(syncId), count: 0 });
      return { ok: true };
    }
    if (!state || state.format !== CATALOG_FORMAT || state.hash !== baseHash) return { ok: false };
    await ctx.db.patch(state._id, { hash: pendingHash(syncId), updatedAt: Date.now() });
    return { ok: true };
  },
});

/**
 * Fim de um envio só da diferença (action "commit"): apaga as turmas que saíram e grava o
 * hash novo. Exige um `begin` com `baseHash` e o mesmo `syncId` antes.
 */
export const commitDeltaFromPipeline = internalMutation({
  args: {
    semester: v.number(),
    campus: campusValidator,
    syncId: v.string(),
    hash: v.string(),
    count: v.number(),
    removedKeys: v.array(v.string()),
  },
  handler: async (ctx, { syncId, hash, count, removedKeys, ...scope }) => {
    const state = await requireSync(ctx, scope, syncId);
    // Remoção em quantidade só pelo envio completo, que tem a trava do finalize.
    if (
      removedKeys.length > DELTA_MAX_REMOVED ||
      removedKeys.length > state.count / 2 ||
      count < 1
    ) {
      throw new Error(
        `apagaria ${removedKeys.length} de ${state.count} turmas (ficariam ${count}): recusado`
      );
    }
    let deleted = 0;
    for (const key of removedKeys) {
      const dash = key.indexOf('-');
      const subjectCode = key.slice(0, dash).trim().toUpperCase();
      const classGroup = key
        .slice(dash + 1)
        .trim()
        .toUpperCase();
      if (dash < 1 || !classGroup) throw new Error(`chave inválida: ${key}`);
      const doc = (
        await ctx.db
          .query('courseOfferings')
          .withIndex('by_semester_code_group', (q) =>
            q
              .eq('semester', scope.semester)
              .eq('subjectCode', subjectCode)
              .eq('classGroup', classGroup)
          )
          .collect()
      ).find((row) => row.campus === scope.campus);
      if (doc) {
        await ctx.db.delete(doc._id);
        deleted++;
      }
    }
    await setCatalogState(ctx, scope, { hash, count });
    return { ok: true, deleted };
  },
});

/** Lote de turmas de um semestre × campus (POST /ingest/course-catalog, action "upsert"). */
export const upsertBatchFromPipeline = internalMutation({
  args: {
    semester: v.number(),
    campus: campusValidator,
    offerings: v.array(courseOfferingInputValidator),
    /** Envio aberto com `begin`; sem ele (pipeline antigo), o hash guardado deixa de valer. */
    syncId: v.optional(v.string()),
  },
  handler: async (ctx, { semester, campus, offerings, syncId }) => {
    if (offerings.length > UPSERT_MAX) throw new Error(`lote acima de ${UPSERT_MAX} turmas`);
    if (syncId) await requireSync(ctx, { semester, campus }, syncId);
    else await setCatalogState(ctx, { semester, campus }, null);
    const now = Date.now();
    let inserted = 0;
    let updated = 0;
    let unchanged = 0;
    for (const offering of offerings) {
      const subjectCode = offering.subjectCode.trim().toUpperCase();
      const classGroup = offering.classGroup.trim().toUpperCase();
      if (!/^[A-Z]{3}\d{4}$/.test(subjectCode) || !classGroup) {
        throw new Error(`turma inválida: ${subjectCode}-${classGroup}`);
      }
      const fields = {
        ...offering,
        subjectCode,
        classGroup,
        searchText: normalize(
          [subjectCode, offering.subjectName, ...offering.professors].join(' ')
        ),
      };
      const existing = (
        await ctx.db
          .query('courseOfferings')
          .withIndex('by_semester_code_group', (q) =>
            q.eq('semester', semester).eq('subjectCode', subjectCode).eq('classGroup', classGroup)
          )
          .collect()
      ).find((doc) => doc.campus === campus);

      if (!existing) {
        await ctx.db.insert('courseOfferings', { semester, campus, ...fields, updatedAt: now });
        inserted++;
      } else if (sameData({ ...toPublic(existing), searchText: existing.searchText }, fields)) {
        unchanged++;
      } else {
        await ctx.db.patch(existing._id, { ...fields, updatedAt: now });
        updated++;
      }
    }
    return { inserted, updated, unchanged };
  },
});

/**
 * Fim do envio de um semestre × campus (action "finalize"): `keys` é a lista completa de
 * turmas ("INE5402-02208A"); o que não estiver nela foi cancelado/removido no CAGR.
 * Recusa listas que apagariam mais da metade do catálogo (coleta truncada).
 */
export const finalizeFromPipeline = internalMutation({
  args: {
    semester: v.number(),
    campus: campusValidator,
    keys: v.array(v.string()),
    /** Hash do catálogo enviado; sem ele, o estado fica desconhecido (próximo envio completo). */
    hash: v.optional(v.string()),
    syncId: v.optional(v.string()),
  },
  handler: async (ctx, { semester, campus, keys, hash, syncId }) => {
    if (syncId) await requireSync(ctx, { semester, campus }, syncId);
    if (keys.length === 0) throw new Error('lista de turmas vazia: recusada');
    if (keys.length > FINALIZE_MAX_KEYS) throw new Error('lista de turmas grande demais');
    const docs = await ctx.db
      .query('courseOfferings')
      .withIndex('by_semester_campus_code', (q) => q.eq('semester', semester).eq('campus', campus))
      .collect();
    const keep = new Set(keys.map((key) => key.trim().toUpperCase()));
    const stale = docs.filter((doc) => !keep.has(offeringKey(doc)));
    if (docs.length > 50 && stale.length > docs.length / 2) {
      throw new Error(
        `apagaria ${stale.length} de ${docs.length} turmas de ${semester} ${campus}: recusado`
      );
    }
    await Promise.all(stale.map((doc) => ctx.db.delete(doc._id)));
    const kept = docs.length - stale.length;
    await setCatalogState(
      ctx,
      { semester, campus },
      hash && syncId && kept === keep.size ? { hash, count: kept } : null
    );
    return { deleted: stale.length, kept };
  },
});

/** Cron semanal: fica só o semestre corrente, o anterior e os futuros. */
export const purgeOld = internalMutation({
  args: {},
  handler: async (ctx) => {
    const oldest = previousSemester(currentSemester(Date.now()));
    const docs = await ctx.db
      .query('courseOfferings')
      .withIndex('by_semester_code_group', (q) => q.lt('semester', oldest))
      .take(PURGE_BATCH);
    await Promise.all(docs.map((doc) => ctx.db.delete(doc._id)));
    const states = await ctx.db.query('courseCatalogState').collect();
    await Promise.all(
      states.filter((state) => state.semester < oldest).map((state) => ctx.db.delete(state._id))
    );
    if (docs.length === PURGE_BATCH) {
      await ctx.scheduler.runAfter(0, internal.courseCatalog.purgeOld, {});
    }
    return { deleted: docs.length };
  },
});

/**
 * Matrículas do semestre a partir do Moodle + catálogo (virada de semestre sem login no
 * CAGR), para as salas de matéria e os colegas de turma acompanharem a grade nova.
 *
 * O token do Moodle nunca sai do aparelho: o app manda só código + turma. Para limitar o
 * que dá para forjar, cada par precisa existir no catálogo do semestre, vale no máximo
 * ENROLL_MAX_SUBJECTS disciplinas, há rate limit, e um semestre que já tem matrícula do
 * CAGR não é tocado (o CAGR é a fonte oficial).
 */
export const syncEnrollmentsFromCatalog = mutation({
  args: {
    semester: v.number(),
    subjects: v.array(v.object({ code: v.string(), classGroup: v.string() })),
  },
  handler: async (ctx, { semester, subjects }) => {
    const user = await requireCurrentUser(ctx);
    if (subjects.length > ENROLL_MAX_SUBJECTS) {
      throw new ConvexError(`no máximo ${ENROLL_MAX_SUBJECTS} disciplinas`);
    }
    // Conta de revisão das lojas fica nas salas de demonstração; só aluno verificado entra.
    if (user.isReviewerDemo || !user.badges.includes('verified_ufsc')) {
      return { status: 'not-allowed' as const, enrolled: 0, rejected: 0 };
    }
    // Só o semestre de agora ou o seguinte (a virada acontece perto do início das aulas).
    const current = currentSemester(Date.now());
    if (semester !== current && semester !== nextSemester(current)) {
      return { status: 'out-of-window' as const, enrolled: 0, rejected: 0 };
    }

    const existing = await ctx.db
      .query('enrollments')
      .withIndex('by_user_semester', (q) => q.eq('userId', user._id).eq('semester', semester))
      .take(100);
    if (existing.some((row) => row.source !== 'catalog')) {
      return { status: 'cagr' as const, enrolled: 0, rejected: 0 };
    }
    const wanted = new Map<string, Doc<'courseOfferings'>>();
    let rejected = 0;
    for (const subject of subjects) {
      const subjectCode = subject.code.trim().toUpperCase();
      const classGroup = subject.classGroup.trim().toUpperCase();
      // Turma do campus de vínculo do aluno (matéria em outro campus só pelo CAGR).
      const offering = (
        await ctx.db
          .query('courseOfferings')
          .withIndex('by_semester_code_group', (q) =>
            q.eq('semester', semester).eq('subjectCode', subjectCode).eq('classGroup', classGroup)
          )
          .collect()
      ).find((doc) => !user.campus || doc.campus === user.campus);
      if (offering) wanted.set(offeringKey(offering), offering);
      else rejected++;
    }

    const existingKeys = new Set(existing.map(offeringKeyOfEnrollment));
    const unchanged =
      existing.length === wanted.size && [...wanted.keys()].every((key) => existingKeys.has(key));
    if (unchanged) return { status: 'synced' as const, enrolled: wanted.size, rejected };
    // Cada troca de salas gasta uma ficha de um balde pequeno: sem o CAGR para confirmar,
    // não dá para usar a mutation para passear pelas salas da universidade.
    await consumeRateLimit(ctx, 'catalogEnrollment', user._id);

    const now = Date.now();
    for (const row of existing) {
      if (!wanted.has(offeringKeyOfEnrollment(row))) await ctx.db.delete(row._id);
    }
    for (const [key, offering] of wanted) {
      if (existingKeys.has(key)) continue;
      await ctx.db.insert('enrollments', {
        userId: user._id,
        semester,
        subjectCode: offering.subjectCode,
        subjectName: offering.subjectName,
        classGroup: offering.classGroup,
        campus: offering.campus,
        source: 'catalog',
        updatedAt: now,
      });
    }
    return { status: 'synced' as const, enrolled: wanted.size, rejected };
  },
});

const offeringKeyOfEnrollment = (row: Doc<'enrollments'>) => `${row.subjectCode}-${row.classGroup}`;

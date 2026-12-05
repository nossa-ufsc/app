import type { MutationCtx } from '../_generated/server';
import type { Id } from '../_generated/dataModel';
import { fail } from './community';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MB = 1024 * 1024;

/**
 * Token buckets: cada chave começa cheia (`capacity`) e recupera `rate` fichas por
 * `period`. Cada ação gasta uma ficha (ou `cost` fichas, como os bytes de um upload);
 * sem fichas, `RATE_LIMITED` com `retryAfterMs`.
 *
 * Tudo que custa dinheiro (moderação por IA, chamadas ao CAS da UFSC, storage) ou que
 * invalida queries de muita gente (votos) passa por aqui. Os limites são folgados para
 * uso normal e só seguram scripts.
 */
export const RATE_LIMITS = {
  // Por pessoa
  post: { rate: 5, period: 10 * MINUTE, capacity: 5 },
  comment: { rate: 20, period: 10 * MINUTE, capacity: 10 },
  /** Edição de post: passa pela moderação de novo (chamada paga), como publicar. */
  postEdit: { rate: 10, period: HOUR, capacity: 5 },
  deadline: { rate: 5, period: DAY, capacity: 3 },
  /** Sincronização automática de prazos do Moodle para a turma. */
  moodleDeadlineSync: { rate: 12, period: HOUR, capacity: 6 },
  /** Sugerir pesos pra turma (passa pela moderação). */
  gradeScheme: { rate: 5, period: DAY, capacity: 3 },
  /** Usar a sugestão de alguém (mexe no contador que ordena a lista da turma). */
  gradeSchemeAdopt: { rate: 20, period: HOUR, capacity: 10 },
  /** Toda chamada à IA de moderação, inclusive as reprovadas. */
  moderation: { rate: 40, period: HOUR, capacity: 15 },
  vote: { rate: 60, period: MINUTE, capacity: 30 },
  save: { rate: 60, period: MINUTE, capacity: 30 },
  /** Confirmar/cancelar presença em evento (cada toque re-executa a lista de quem vai). */
  attendance: { rate: 30, period: HOUR, capacity: 15 },
  report: { rate: 10, period: HOUR, capacity: 10 },
  block: { rate: 20, period: HOUR, capacity: 10 },
  /** URLs de upload. Um post pode levar até 7 arquivos (4 imagens + 3 documentos). */
  upload: { rate: 40, period: HOUR, capacity: 14 },
  /** Bytes anexados a posts por pessoa (cobrado ao publicar, mesmo se a moderação reprovar). */
  attachmentBytes: { rate: 50 * MB, period: DAY, capacity: 50 * MB },
  profile: { rate: 20, period: HOUR, capacity: 10 },
  guidelines: { rate: 5, period: HOUR, capacity: 3 },
  event: { rate: 3, period: DAY, capacity: 3 },
  enrollmentSync: { rate: 10, period: HOUR, capacity: 5 },
  /** Matrícula pelo catálogo (sem CAGR): troca de salas sem prova oficial, então bem curta. */
  catalogEnrollment: { rate: 4, period: DAY, capacity: 4 },
  deleteAccount: { rate: 2, period: DAY, capacity: 2 },
  /** Registro de aparelho para push (só quando algo mudou). */
  pushRegister: { rate: 20, period: HOUR, capacity: 10 },
  /** Pushes de comunidade que uma pessoa recebe (excedente fica só na Atividade). */
  pushReceived: { rate: 5, period: HOUR, capacity: 5 },

  // Por sala da turma (chave `matéria|semestre|turma`)
  /** Push de aviso/prova da turma: um a cada 6 h por sala. */
  classPostPush: { rate: 1, period: 6 * HOUR, capacity: 1 },
  /** Push de data compartilhada da turma. */
  classDeadlinePush: { rate: 3, period: DAY, capacity: 3 },

  // Globais (chave fixa): teto de gasto mesmo com muitas contas
  moderationGlobal: { rate: 5000, period: DAY, capacity: 600 },
  /** Teto de chamadas ao CAS; só chega aqui quem passou pelo `cagrExchangeFailed`. */
  cagrExchange: { rate: 900, period: MINUTE, capacity: 300 },
  /** Trocas que o CAS recusou (código inválido/vencido). Login que dá certo não gasta. */
  cagrExchangeFailed: { rate: 300, period: MINUTE, capacity: 120 },
  /** Códigos de revisão errados (o certo nunca é barrado por aqui). */
  reviewerLogin: { rate: 10, period: HOUR, capacity: 5 },
  /** Renovação e encerramento de sessão (actions públicas sem JWT). */
  refreshSession: { rate: 600, period: MINUTE, capacity: 200 },
  logout: { rate: 600, period: MINUTE, capacity: 200 },
} as const;

export type RateLimitName = keyof typeof RATE_LIMITS;

export const GLOBAL_KEY = 'global';

/**
 * Buckets globais são divididos em shards para evitar conflitos de escrita (OCC) quando
 * muitas pessoas agem ao mesmo tempo (ex.: início do semestre ou post viral).
 */
const GLOBAL_SHARDS: Partial<Record<RateLimitName, number>> = {
  moderationGlobal: 8,
  cagrExchange: 8,
  cagrExchangeFailed: 8,
  refreshSession: 8,
  logout: 8,
};

function resolveBucket(name: RateLimitName, key: string) {
  const { rate, period, capacity } = RATE_LIMITS[name];
  const shards = key === GLOBAL_KEY ? (GLOBAL_SHARDS[name] ?? 1) : 1;
  if (shards <= 1) return { bucketKey: key, rate, period, capacity };
  const shard = Math.floor(Math.random() * shards);
  return {
    bucketKey: `${key}:${shard}`,
    rate: rate / shards,
    period,
    capacity: Math.max(1, capacity / shards),
  };
}

/**
 * Gasta uma ficha de `name` para `key` (normalmente o id do usuário). Roda dentro da
 * mutation, então concorre de forma transacional: chamadas em paralelo não furam o limite.
 */
export async function consumeRateLimit(
  ctx: MutationCtx,
  name: RateLimitName,
  key: string,
  cost = 1
) {
  const result = await takeToken(ctx, name, key, cost);
  if (!result.ok) fail('RATE_LIMITED', { retryAfterMs: result.retryAfterMs });
}

/** Confere se ainda há ficha sem gastar (para buckets cobrados só depois, ex.: falhas). */
export async function assertRateLimitTokens(ctx: MutationCtx, name: RateLimitName, key: string) {
  const { bucketKey, rate, period, capacity } = resolveBucket(name, key);
  const row = await ctx.db
    .query('rateLimits')
    .withIndex('by_name_key', (q) => q.eq('name', name).eq('key', bucketKey))
    .unique();
  if (!row) return;
  const tokens = Math.min(capacity, row.tokens + ((Date.now() - row.updatedAt) * rate) / period);
  if (tokens < 1) {
    fail('RATE_LIMITED', { retryAfterMs: Math.ceil(((1 - tokens) * period) / rate) });
  }
}

/** Gasta uma ficha e devolve o shard, para `refundRateLimit` devolver se a ação der certo. */
export async function reserveRateLimit(ctx: MutationCtx, name: RateLimitName, key: string) {
  const result = await takeToken(ctx, name, key);
  if (!result.ok) return fail('RATE_LIMITED', { retryAfterMs: result.retryAfterMs });
  return result.bucketKey;
}

/** Devolve uma ficha reservada por `reserveRateLimit` (mesmo shard, sem passar da capacidade). */
export async function refundRateLimit(ctx: MutationCtx, name: RateLimitName, bucketKey: string) {
  const { rate, period, capacity } = RATE_LIMITS[name];
  const shards = bucketKey.startsWith(`${GLOBAL_KEY}:`) ? (GLOBAL_SHARDS[name] ?? 1) : 1;
  const shardRate = rate / shards;
  const shardCapacity = shards > 1 ? Math.max(1, capacity / shards) : capacity;
  const row = await ctx.db
    .query('rateLimits')
    .withIndex('by_name_key', (q) => q.eq('name', name).eq('key', bucketKey))
    .unique();
  if (!row) return;
  const now = Date.now();
  const tokens = Math.min(
    shardCapacity,
    row.tokens + ((now - row.updatedAt) * shardRate) / period + 1
  );
  await ctx.db.patch(row._id, { tokens, updatedAt: now });
}

/** Como `consumeRateLimit`, mas devolve `false` sem lançar (para efeitos colaterais opcionais). */
export async function tryConsumeRateLimit(ctx: MutationCtx, name: RateLimitName, key: string) {
  return (await takeToken(ctx, name, key)).ok;
}

async function takeToken(
  ctx: MutationCtx,
  name: RateLimitName,
  key: string,
  cost = 1
): Promise<{ ok: true; bucketKey: string } | { ok: false; retryAfterMs: number }> {
  const { bucketKey, rate, period, capacity } = resolveBucket(name, key);
  const now = Date.now();
  const row = await ctx.db
    .query('rateLimits')
    .withIndex('by_name_key', (q) => q.eq('name', name).eq('key', bucketKey))
    .unique();

  const refill = row ? ((now - row.updatedAt) * rate) / period : capacity;
  const tokens = Math.min(capacity, (row?.tokens ?? 0) + refill);
  if (tokens < cost) {
    return { ok: false, retryAfterMs: Math.ceil(((cost - tokens) * period) / rate) };
  }

  if (row) {
    await ctx.db.patch(row._id, { tokens: tokens - cost, updatedAt: now });
  } else {
    await ctx.db.insert('rateLimits', {
      name,
      key: bucketKey,
      tokens: tokens - cost,
      updatedAt: now,
    });
  }
  return { ok: true, bucketKey };
}

/** Fichas da ação (`post`, `comment`, `deadline`) + da IA, por pessoa e no total. */
export async function consumeModerationBudget(
  ctx: MutationCtx,
  userId: Id<'users'>,
  action: 'post' | 'postEdit' | 'comment' | 'deadline' | 'gradeScheme'
) {
  await consumeRateLimit(ctx, action, userId);
  await consumeRateLimit(ctx, 'moderation', userId);
  await consumeRateLimit(ctx, 'moderationGlobal', GLOBAL_KEY);
}

/** Buckets parados há mais que isso já estão cheios de novo e podem ser apagados. */
export const RATE_LIMIT_IDLE_MS = 2 * DAY;

import { v } from 'convex/values';
import {
  internalAction,
  internalMutation,
  internalQuery,
  type QueryCtx,
} from './_generated/server';
import { internal } from './_generated/api';
import {
  MONITORED_JOBS,
  REMIND_AFTER_MS,
  RESTAURANTS,
  evaluateHealth,
  formatAlertMessage,
  formatBrt,
  redactLog,
  type HealthIssue,
  type HealthSnapshot,
  type RunSummary,
} from './lib/health';

/**
 * Monitoramento dos pipelines: o VPS avisa cada execução (`/ingest/pipeline-run`), as rotas
 * de ingestão marcam a última chamada, e um cron (`crons.ts`) avalia as regras de
 * `lib/health.ts` e manda alerta no ntfy (env `NTFY_TOPIC`, só no prod) quando um problema
 * abre, fecha ou segue aberto há dias. A rotina semanal lê tudo por `/admin/status`.
 */

const DAY = 24 * 60 * 60 * 1000;
const RETENTION_MS = 60 * DAY;
const HEARTBEAT_JOBS = new Set(
  MONITORED_JOBS.filter((j) => j.source === 'heartbeat').map((j) => j.key)
);

interface AlertChanges {
  opened: HealthIssue[];
  stillOpen: HealthIssue[];
  resolved: { key: string; message: string }[];
}

const issueValidator = v.object({
  key: v.string(),
  severity: v.union(v.literal('error'), v.literal('warning')),
  message: v.string(),
});

export const recordRun = internalMutation({
  args: {
    job: v.string(),
    startedAt: v.number(),
    finishedAt: v.number(),
    exitCode: v.number(),
    failedItems: v.array(v.string()),
    tail: v.string(),
  },
  handler: async (ctx, args) => {
    if (!HEARTBEAT_JOBS.has(args.job)) throw new Error(`job desconhecido: ${args.job}`);
    const now = Date.now();
    // Relógio do VPS muito fora (ou payload errado) estragaria a detecção de silêncio.
    if (
      Math.abs(args.finishedAt - now) > 10 * 60 * 1000 ||
      args.startedAt > args.finishedAt ||
      args.finishedAt - args.startedAt > DAY
    ) {
      throw new Error('horários fora do esperado');
    }
    return await ctx.db.insert('pipelineRuns', {
      job: args.job,
      startedAt: args.startedAt,
      finishedAt: args.finishedAt,
      exitCode: args.exitCode,
      failedItems: args.failedItems.slice(0, 20).map((item) => item.slice(0, 60)),
      tail: redactLog(args.tail),
    });
  },
});

export const touchSignal = internalMutation({
  args: { source: v.string() },
  handler: async (ctx, { source }) => {
    const existing = await ctx.db
      .query('pipelineSignals')
      .withIndex('by_source', (q) => q.eq('source', source))
      .unique();
    const now = Date.now();
    if (existing && now - existing.lastSeenAt < 60_000) return;
    if (existing) await ctx.db.patch(existing._id, { lastSeenAt: now });
    else await ctx.db.insert('pipelineSignals', { source, lastSeenAt: now });
  },
});

async function latestRuns(ctx: QueryCtx) {
  const runs: Record<string, RunSummary | undefined> = {};
  for (const job of HEARTBEAT_JOBS) {
    const run = await ctx.db
      .query('pipelineRuns')
      .withIndex('by_job_started', (q) => q.eq('job', job))
      .order('desc')
      .first();
    if (run) {
      runs[job] = {
        job,
        startedAt: run.startedAt,
        finishedAt: run.finishedAt,
        exitCode: run.exitCode,
        failedItems: run.failedItems,
        tail: run.tail,
      };
    }
  }
  return runs;
}

async function buildSnapshot(ctx: QueryCtx): Promise<HealthSnapshot> {
  const signals: Record<string, number> = {};
  for (const row of await ctx.db.query('pipelineSignals').take(50)) {
    signals[row.source] = row.lastSeenAt;
  }

  const menus = [];
  for (const restaurant of RESTAURANTS) {
    const doc = await ctx.db
      .query('menus')
      .withIndex('by_restaurant_key', (q) => q.eq('restaurantKey', restaurant.key))
      .unique();
    if (!doc) continue;
    menus.push({
      restaurantKey: restaurant.key,
      kind: Array.isArray(doc.menu.cardapio) ? ('days' as const) : ('image' as const),
      imageUrl: Array.isArray(doc.menu.cardapio) ? null : doc.menu.cardapio.url_imagem,
      diaInicial: doc.menu.diaInicial,
      diaFinal: doc.menu.diaFinal,
      updatedAt: doc.updatedAt,
    });
  }

  const catalogPending = (await ctx.db.query('courseCatalogState').take(200))
    .filter((state) => state.hash.startsWith('pending:'))
    .map((state) => ({ semester: state.semester, campus: state.campus, since: state.updatedAt }));

  // Eventos espelhados do Supabase (com externalId) são moderados lá, não contam aqui.
  const pendingEvents = await ctx.db
    .query('events')
    .withIndex('by_status_external_created', (q) =>
      q.eq('status', 'pending').eq('externalId', undefined)
    )
    .take(200);

  const hiddenTimes: number[] = [];
  let hiddenContent = 0;
  const posts = await ctx.db
    .query('posts')
    .withIndex('by_status_updated', (q) => q.eq('status', 'hidden_by_reports'))
    .take(100);
  const comments = await ctx.db
    .query('comments')
    .withIndex('by_status_updated', (q) => q.eq('status', 'hidden_by_reports'))
    .take(100);
  const deadlines = await ctx.db
    .query('sharedDeadlines')
    .withIndex('by_status_created', (q) => q.eq('status', 'hidden_by_reports'))
    .take(100);
  const schemes = await ctx.db
    .query('gradeSchemes')
    .withIndex('by_status_updated', (q) => q.eq('status', 'hidden_by_reports'))
    .take(100);
  for (const doc of [...posts, ...comments, ...schemes]) {
    hiddenContent++;
    hiddenTimes.push(doc.updatedAt);
  }
  for (const doc of deadlines) {
    hiddenContent++;
    hiddenTimes.push(doc.createdAt);
  }

  return {
    runs: await latestRuns(ctx),
    signals,
    menus,
    catalogPending,
    moderation: {
      pendingNativeEvents: pendingEvents.length,
      oldestPendingEventAt: pendingEvents[0]?.createdAt ?? null,
      hiddenContent,
      oldestHiddenAt: hiddenTimes.length ? Math.min(...hiddenTimes) : null,
    },
  };
}

export const snapshot = internalQuery({
  args: {},
  handler: async (ctx) => await buildSnapshot(ctx),
});

/**
 * Tudo o que a rotina semanal precisa numa chamada (`POST /admin/status`). Sem texto de usuário;
 * o `tail` dos jobs que falharam é log dos scrapers (pode citar páginas da UFSC).
 */
export const statusReport = internalQuery({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const snap = await buildSnapshot(ctx);
    const issues = evaluateHealth(snap, now);

    const openAlerts = await ctx.db
      .query('healthAlerts')
      .withIndex('by_resolved', (q) => q.eq('resolvedAt', undefined))
      .take(100);

    const weekAgo = now - 7 * DAY;
    const userReportsLast7d = (
      await ctx.db
        .query('reports')
        .withIndex('by_type_created', (q) => q.eq('targetType', 'user').gte('createdAt', weekAgo))
        .take(500)
    ).length;

    const calendars = (await ctx.db.query('academicCalendars').take(100)).map((c) => ({
      semester: c.semester,
      campus: c.campus,
      startDate: c.startDate,
      endDate: c.endDate,
      updatedAt: new Date(c.updatedAt).toISOString(),
    }));

    const catalog = (await ctx.db.query('courseCatalogState').take(200)).map((s) => ({
      semester: s.semester,
      campus: s.campus,
      count: s.count,
      pending: s.hash.startsWith('pending:'),
      updatedAt: new Date(s.updatedAt).toISOString(),
    }));

    const iso = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString() : null);

    return {
      generatedAt: new Date(now).toISOString(),
      generatedAtBrt: formatBrt(now),
      issues,
      openAlerts: openAlerts.map((a) => ({
        key: a.key,
        severity: a.severity,
        message: a.message,
        openedAt: new Date(a.openedAt).toISOString(),
      })),
      jobs: MONITORED_JOBS.map((job) => {
        const run = snap.runs[job.key];
        return {
          key: job.key,
          label: job.label,
          source: job.source,
          schedule: job.schedule,
          lastRun: run
            ? {
                startedAt: iso(run.startedAt),
                finishedAt: iso(run.finishedAt),
                exitCode: run.exitCode,
                failedItems: run.failedItems,
                tail: run.exitCode === 0 ? undefined : run.tail,
              }
            : null,
          lastIngestAt: iso(snap.signals[job.signalKey]),
        };
      }),
      ingestSignals: Object.fromEntries(
        Object.entries(snap.signals).map(([source, at]) => [source, iso(at)])
      ),
      menus: RESTAURANTS.map((restaurant) => {
        const menu = snap.menus.find((m) => m.restaurantKey === restaurant.key);
        return {
          restaurantKey: restaurant.key,
          label: restaurant.label,
          closed: !!restaurant.closed,
          kind: menu?.kind ?? null,
          imageUrl: menu?.imageUrl ?? null,
          diaInicial: menu?.diaInicial ?? null,
          diaFinal: menu?.diaFinal ?? null,
          updatedAt: iso(menu?.updatedAt),
        };
      }),
      calendars,
      catalog,
      moderation: {
        pendingNativeEvents: snap.moderation.pendingNativeEvents,
        oldestPendingEventAt: iso(snap.moderation.oldestPendingEventAt),
        hiddenContent: snap.moderation.hiddenContent,
        oldestHiddenAt: iso(snap.moderation.oldestHiddenAt),
        userReportsLast7d,
      },
    };
  },
});

/**
 * Abre alertas novos, fecha os que sumiram e devolve o que notificar. Um alerta aberto
 * volta a ser lembrado a cada `REMIND_AFTER_MS`. Com `dryRun`, só calcula: o cron manda a
 * notificação primeiro e grava depois, para uma falha do ntfy não engolir o alerta.
 */
export const syncAlerts = internalMutation({
  args: { issues: v.array(issueValidator), dryRun: v.boolean() },
  handler: async (ctx, { issues, dryRun }): Promise<AlertChanges> => {
    const now = Date.now();
    const open = await ctx.db
      .query('healthAlerts')
      .withIndex('by_resolved', (q) => q.eq('resolvedAt', undefined))
      .take(200);
    const openByKey = new Map(open.map((alert) => [alert.key, alert]));
    const current = new Set(issues.map((issue) => issue.key));

    const opened: HealthIssue[] = [];
    const stillOpen: HealthIssue[] = [];
    const resolved: { key: string; message: string }[] = [];

    for (const alert of open) {
      if (current.has(alert.key)) continue;
      if (!dryRun) await ctx.db.patch(alert._id, { resolvedAt: now });
      resolved.push({ key: alert.key, message: alert.message });
    }
    for (const issue of issues) {
      const existing = openByKey.get(issue.key);
      if (!existing) {
        openByKey.set(issue.key, { ...issue, notifiedAt: now } as (typeof open)[number]);
        if (!dryRun)
          await ctx.db.insert('healthAlerts', {
            ...issue,
            openedAt: now,
            lastSeenAt: now,
            notifiedAt: now,
          });
        opened.push(issue);
        continue;
      }
      const remind = now - existing.notifiedAt >= REMIND_AFTER_MS;
      if (!dryRun)
        await ctx.db.patch(existing._id, {
          message: issue.message,
          severity: issue.severity,
          lastSeenAt: now,
          ...(remind ? { notifiedAt: now } : {}),
        });
      if (remind) stillOpen.push(issue);
    }

    return { opened, stillOpen, resolved };
  },
});

async function sendNtfy(message: { title: string; body: string; priority: string; tags: string }) {
  const topic = process.env.NTFY_TOPIC;
  if (!topic) return false;
  let lastError = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
        method: 'POST',
        body: message.body,
        signal: AbortSignal.timeout(10_000),
        headers: {
          // Cabeçalho HTTP só aceita latin-1: o título vai no formato RFC 2047.
          Title: `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(message.title)))}?=`,
          Priority: message.priority,
          Tags: message.tags,
        },
      });
      if (response.ok) return true;
      lastError = `ntfy respondeu ${response.status}`;
      if (response.status < 500 && response.status !== 429) break;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000 * (attempt + 1)));
  }
  throw new Error(lastError);
}

/** Cron: avalia as regras e notifica o que mudou. */
export const check = internalAction({
  args: {},
  handler: async (ctx): Promise<{ issues: number; sent: boolean } & AlertChanges> => {
    const snap: HealthSnapshot = await ctx.runQuery(internal.health.snapshot, {});
    const issues = evaluateHealth(snap, Date.now());
    const changes: AlertChanges = await ctx.runMutation(internal.health.syncAlerts, {
      issues,
      dryRun: true,
    });
    const message = formatAlertMessage(changes);
    // Sem ntfy (dev) grava do mesmo jeito; se o envio falhar, nada é gravado e o próximo
    // cron tenta de novo.
    const sent = message ? await sendNtfy(message) : false;
    await ctx.runMutation(internal.health.syncAlerts, { issues, dryRun: false });
    return { issues: issues.length, ...changes, sent };
  },
});

/** `npx convex run health:sendTestNotification --prod` confere se o celular recebe. */
export const sendTestNotification = internalAction({
  args: {},
  handler: async () => {
    const sent = await sendNtfy({
      title: 'Nossa UFSC: teste do monitoramento',
      body: 'Se chegou, os alertas dos pipelines vão chegar aqui também.',
      priority: 'default',
      tags: 'white_check_mark',
    });
    return { sent };
  },
});

export const pruneOld = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - RETENTION_MS;
    let removed = 0;
    for (const job of HEARTBEAT_JOBS) {
      const old = await ctx.db
        .query('pipelineRuns')
        .withIndex('by_job_started', (q) => q.eq('job', job).lt('startedAt', cutoff))
        .take(500);
      for (const run of old) await ctx.db.delete(run._id);
      removed += old.length;
    }
    const resolved = await ctx.db
      .query('healthAlerts')
      .withIndex('by_resolved', (q) => q.gt('resolvedAt', 0).lt('resolvedAt', cutoff))
      .take(500);
    for (const alert of resolved) await ctx.db.delete(alert._id);
    return { removed, alerts: resolved.length };
  },
});

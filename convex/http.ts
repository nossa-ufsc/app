import { httpRouter } from 'convex/server';
import { httpAction } from './_generated/server';
import { internal } from './_generated/api';

const http = httpRouter();

/** Compara em tempo constante (o tempo da resposta não revela quantos caracteres batem). */
function safeEqual(a: string, b: string) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function hasBearer(request: Request, expected: string | undefined) {
  if (!expected) return false;
  return safeEqual(request.headers.get('authorization') ?? '', `Bearer ${expected}`);
}

/**
 * Cada pipeline tem a própria chave, para que o vazamento de um (o cardápio roda num
 * VPS, os outros no GitHub Actions) não deixe ninguém publicar eventos "oficiais" ou
 * trocar a rede de ônibus. Enquanto a chave da rota não estiver configurada, vale a
 * antiga `INGEST_API_KEY` (configure as cinco e apague a antiga).
 */
type IngestRoute = 'MENU' | 'CALENDAR' | 'EVENTS' | 'BUS' | 'CATALOG';
function isAuthorizedIngest(request: Request, route: IngestRoute): boolean {
  return hasBearer(request, process.env[`INGEST_${route}_KEY`] ?? process.env.INGEST_API_KEY);
}

/** Moderação da comunidade: token próprio (ADMIN_API_KEY), separado das chaves dos pipelines. */
function isAuthorizedAdmin(request: Request): boolean {
  return hasBearer(request, process.env.ADMIN_API_KEY);
}

/**
 * Operação (rotina semanal): status dos pipelines e moderação de eventos. Token separado
 * (ADMIN_OPS_KEY) para que quem só monitora não consiga ocultar posts nem suspender contas.
 */
function isAuthorizedOps(request: Request): boolean {
  return hasBearer(request, process.env.ADMIN_OPS_KEY) || isAuthorizedAdmin(request);
}

/** Aviso de execução dos jobs do VPS: chave própria, não publica nada no app. */
function isAuthorizedHeartbeat(request: Request): boolean {
  return hasBearer(request, process.env.INGEST_HEARTBEAT_KEY);
}

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const tooLarge = (request: Request) =>
  Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES;

/** Lê o corpo respeitando o limite mesmo sem `Content-Length` (ex.: Transfer-Encoding: chunked). */
async function readJsonBody<T = unknown>(
  request: Request
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  if (tooLarge(request)) {
    return { ok: false, response: jsonResponse({ error: 'Payload grande demais' }, 413) };
  }
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    return { ok: false, response: jsonResponse({ error: 'Payload grande demais' }, 413) };
  }
  try {
    return { ok: true, data: JSON.parse(raw) as T };
  } catch {
    return { ok: false, response: jsonResponse({ error: 'JSON inválido' }, 400) };
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

http.route({
  path: '/health',
  method: 'GET',
  handler: httpAction(async () => jsonResponse({ ok: true, service: 'nossa-ufsc-convex' })),
});

/**
 * Pipeline de cardápio do RU:
 * POST /ingest/menu
 * Body: { restaurantKey: string, menu: Menu }
 */
http.route({
  path: '/ingest/menu',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    if (!isAuthorizedIngest(request, 'MENU')) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }
    const parsed = await readJsonBody<{ restaurantKey: string; menu: unknown }>(request);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    const id = await ctx.runMutation(internal.menus.upsertFromPipeline, {
      restaurantKey: body.restaurantKey,
      menu: body.menu as never,
    });
    await ctx.runMutation(internal.health.touchSignal, { source: 'menu' });

    return jsonResponse({ ok: true, id });
  }),
});

/**
 * Pipeline do calendário acadêmico (nossa-ufsc/calendario-ufsc):
 * POST /ingest/academic-calendar
 * Body: AcademicCalendar
 */
http.route({
  path: '/ingest/academic-calendar',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    if (!isAuthorizedIngest(request, 'CALENDAR')) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }
    const parsed = await readJsonBody<Record<string, unknown>>(request);
    if (!parsed.ok) return parsed.response;
    const id = await ctx.runMutation(
      internal.academicCalendars.upsertFromPipeline,
      parsed.data as never
    );
    await ctx.runMutation(internal.health.touchSignal, { source: 'calendar' });

    return jsonResponse({ ok: true, id });
  }),
});

/**
 * Pipelines de eventos (Cheers / UFSC oficial):
 * POST /ingest/events
 * Body: { events: [...] }
 */
http.route({
  path: '/ingest/events',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    if (!isAuthorizedIngest(request, 'EVENTS')) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }
    const parsed = await readJsonBody<{ events: unknown }>(request);
    if (!parsed.ok) return parsed.response;
    const result = await ctx.runMutation(internal.events.upsertManyFromPipeline, {
      events: parsed.data.events as never,
    });
    await ctx.runMutation(internal.health.touchSignal, { source: 'events' });

    return jsonResponse({ ok: true, ...result });
  }),
});

/**
 * Pipeline de ônibus (nossa-ufsc/onibus-ufsc):
 * POST /ingest/bus-lines
 * Body: rede de um campus (ver busNetworkValidator em validators.ts)
 */
http.route({
  path: '/ingest/bus-lines',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    if (!isAuthorizedIngest(request, 'BUS')) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }
    const parsed = await readJsonBody<{ linhas: unknown[] }>(request);
    if (!parsed.ok) return parsed.response;
    const network = parsed.data;
    const id = await ctx.runMutation(internal.busNetworks.upsertFromPipeline, {
      network: network as never,
    });
    await ctx.runMutation(internal.health.touchSignal, { source: 'onibus' });

    return jsonResponse({ ok: true, id, linhas: network.linhas.length });
  }),
});

/**
 * Catálogo de turmas (nossa-ufsc/turmas-ufsc), um semestre × campus por vez:
 * POST /ingest/course-catalog
 * Body: { action: 'status', semester, campus }  → { state: { hash, count } | null }
 *       { action: 'begin', semester, campus, syncId, baseHash? }  → { ok }
 *       (`syncId` vai também em upsert/finalize/commit desse envio)
 *       { action: 'upsert', semester, campus, offerings: [...] }  (lotes de até 500)
 *       { action: 'finalize', semester, campus, keys: ['INE5402-02208A', …], hash? }
 *       → envio completo: apaga as turmas do semestre × campus que não estão em `keys`
 *       { action: 'commit', semester, campus, hash, count, removedKeys: [...] }
 *       → envio só da diferença: apaga `removedKeys`
 */
http.route({
  path: '/ingest/course-catalog',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    if (!isAuthorizedIngest(request, 'CATALOG')) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }
    const parsed = await readJsonBody<Record<string, any>>(request);
    if (!parsed.ok) return parsed.response;
    // Argumento inválido (tipo errado) é recusado pelo validator da mutation.
    const body = parsed.data;
    if (!body || typeof body !== 'object') return jsonResponse({ error: 'JSON inválido' }, 400);
    if (body.action === 'status') {
      const state = await ctx.runQuery(internal.courseCatalog.catalogStateFromPipeline, {
        semester: body.semester,
        campus: body.campus,
      });
      // Sinal da coleta: `status` abre todo envio (mesmo quando o hash não mudou).
      await ctx.runMutation(internal.health.touchSignal, { source: 'catalog' });
      return jsonResponse({ ok: true, state });
    }
    if (body.action === 'begin') {
      const result = await ctx.runMutation(internal.courseCatalog.beginSyncFromPipeline, {
        semester: body.semester,
        campus: body.campus,
        syncId: body.syncId,
        baseHash: body.baseHash,
      });
      return jsonResponse(result);
    }
    if (body.action === 'commit') {
      const result = await ctx.runMutation(internal.courseCatalog.commitDeltaFromPipeline, {
        semester: body.semester,
        campus: body.campus,
        syncId: body.syncId,
        hash: body.hash,
        count: body.count,
        removedKeys: body.removedKeys,
      });
      return jsonResponse(result);
    }
    if (body.action === 'upsert') {
      const result = await ctx.runMutation(internal.courseCatalog.upsertBatchFromPipeline, {
        semester: body.semester,
        campus: body.campus,
        offerings: body.offerings,
        syncId: body.syncId,
      });
      return jsonResponse({ ok: true, ...result });
    }
    if (body.action === 'finalize') {
      const result = await ctx.runMutation(internal.courseCatalog.finalizeFromPipeline, {
        semester: body.semester,
        campus: body.campus,
        keys: body.keys,
        hash: body.hash,
        syncId: body.syncId,
      });
      return jsonResponse({ ok: true, ...result });
    }
    return jsonResponse(
      { error: "action deve ser 'status' | 'begin' | 'upsert' | 'finalize' | 'commit'" },
      400
    );
  }),
});

/**
 * Execução de um job do VPS (wrapper /opt/monitor/heartbeat-run.sh no cron):
 * POST /ingest/pipeline-run
 * Body: { job, startedAt, finishedAt (ms), exitCode, failedItems: string[], tail }
 */
http.route({
  path: '/ingest/pipeline-run',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    if (!isAuthorizedHeartbeat(request)) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }
    const parsed = await readJsonBody<Record<string, unknown>>(request);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    try {
      const id = await ctx.runMutation(internal.health.recordRun, {
        job: body.job as never,
        startedAt: body.startedAt as never,
        finishedAt: body.finishedAt as never,
        exitCode: body.exitCode as never,
        failedItems: (body.failedItems ?? []) as never,
        tail: String(body.tail ?? '').slice(-20000),
      });
      return jsonResponse({ ok: true, id });
    } catch (error) {
      return jsonResponse({ error: error instanceof Error ? error.message : 'inválido' }, 400);
    }
  }),
});

/**
 * Status dos pipelines, cardápios, catálogo e filas (só contagens), para a rotina semanal:
 * POST /admin/status  (ADMIN_OPS_KEY)
 */
http.route({
  path: '/admin/status',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    if (!isAuthorizedOps(request)) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }
    return jsonResponse({ ok: true, ...(await ctx.runQuery(internal.health.statusReport, {})) });
  }),
});

/**
 * Moderação dos eventos criados no app novo (os espelhados do Supabase são
 * moderados lá, na events-admin):
 * POST /admin/events
 * Body: { action: 'pending' } | { action: 'approve' | 'reject', ids: string[] }
 */
http.route({
  path: '/admin/events',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    if (!isAuthorizedOps(request)) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const body = (await request.json().catch(() => ({}))) as { action?: string; ids?: unknown };
    if (body.action === 'pending') {
      const pending = await ctx.runQuery(internal.events.listPendingForModeration, {});
      return jsonResponse({ ok: true, pending });
    }
    if (body.action === 'approve' || body.action === 'reject') {
      const ids = Array.isArray(body.ids) ? body.ids.filter((id) => typeof id === 'string') : [];
      if (!ids.length) return jsonResponse({ error: 'ids obrigatório' }, 400);
      const result = await ctx.runMutation(internal.events.setModerationStatus, {
        ids,
        status: body.action === 'approve' ? 'approved' : 'rejected',
      });
      return jsonResponse({ ok: true, ...result });
    }
    return jsonResponse({ error: "action deve ser 'pending' | 'approve' | 'reject'" }, 400);
  }),
});

/**
 * Moderação da comunidade (ver convex/admin.ts):
 * POST /admin/moderation
 * Body:
 *   { action: 'hidden' }                      → conteúdo oculto por denúncias
 *   { action: 'user-reports' }                → denúncias de perfis
 *   { action: 'restore' | 'remove', targetType: 'post' | 'comment' | 'deadline' | 'gradeScheme', ids: string[] }
 *   { action: 'suspend' | 'unsuspend', userId: string }
 */
http.route({
  path: '/admin/moderation',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    if (!isAuthorizedAdmin(request)) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const body = (await request.json().catch(() => ({}))) as {
      action?: string;
      targetType?: string;
      ids?: unknown;
      userId?: unknown;
    };
    switch (body.action) {
      case 'hidden':
        return jsonResponse({ ok: true, ...(await ctx.runQuery(internal.admin.listHidden, {})) });
      case 'user-reports':
        return jsonResponse({
          ok: true,
          reports: await ctx.runQuery(internal.admin.listUserReports, {}),
        });
      case 'restore':
      case 'remove': {
        const targetType = body.targetType;
        if (
          targetType !== 'post' &&
          targetType !== 'comment' &&
          targetType !== 'deadline' &&
          targetType !== 'gradeScheme'
        ) {
          return jsonResponse(
            { error: "targetType deve ser 'post' | 'comment' | 'deadline' | 'gradeScheme'" },
            400
          );
        }
        const ids = Array.isArray(body.ids) ? body.ids.filter((id) => typeof id === 'string') : [];
        if (!ids.length) return jsonResponse({ error: 'ids obrigatório' }, 400);
        const result = await ctx.runMutation(internal.admin.setContentStatus, {
          targetType,
          ids,
          action: body.action,
        });
        return jsonResponse({ ok: true, ...result });
      }
      case 'suspend':
      case 'unsuspend': {
        if (typeof body.userId !== 'string')
          return jsonResponse({ error: 'userId obrigatório' }, 400);
        const result = await ctx.runMutation(internal.admin.setSuspended, {
          userId: body.userId,
          suspended: body.action === 'suspend',
        });
        return jsonResponse(result, result.ok ? 200 : 404);
      }
      default:
        return jsonResponse(
          {
            error:
              "action deve ser 'hidden' | 'user-reports' | 'restore' | 'remove' | 'suspend' | 'unsuspend'",
          },
          400
        );
    }
  }),
});

export default http;

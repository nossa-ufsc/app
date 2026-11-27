import { v, type Infer } from 'convex/values';
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  type MutationCtx,
} from './_generated/server';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { getCurrentUser, requireCurrentUser } from './lib/auth';
import { fail } from './lib/community';
import { consumeRateLimit } from './lib/rateLimit';

/**
 * Push remoto pelo Expo Push Service (que fala com FCM no Android e APNs no iOS).
 *
 * Fluxo: uma mutation chama `sendPushToUser` → agenda `deliver` (action, faz o POST em lotes
 * de 100) → guarda os tickets → o cron `checkReceipts` lê os recibos e apaga aparelhos que
 * não existem mais (`DeviceNotRegistered`). O texto do push nunca é gravado no banco.
 */

const EXPO_SEND_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';
const SEND_BATCH = 100;
const RECEIPTS_BATCH = 300;
const MAX_ATTEMPTS = 4;
/** O Expo pede ~15 min antes de consultar o recibo; depois de 24 h ele some. */
const RECEIPT_DELAY_MS = 15 * 60 * 1000;
const TICKET_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const TOKEN_PATTERN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,}\]$/;

export const pushMessageValidator = v.object({
  title: v.string(),
  body: v.string(),
  /** Só strings: `url` é a rota aberta ao tocar (ex.: `/post/<id>?comment=<id>`). */
  data: v.optional(v.record(v.string(), v.string())),
  /** Canal Android (criado pelo app em `features/notifications/channels.ts`). */
  channelId: v.optional(v.string()),
  /** Número no ícone do app (iOS). */
  badge: v.optional(v.number()),
});
export type PushMessage = Infer<typeof pushMessageValidator>;

const deliveryValidator = v.object({
  deviceId: v.id('pushDevices'),
  token: v.string(),
  message: pushMessageValidator,
});
type Delivery = Infer<typeof deliveryValidator>;

// ---------------------------------------------------------------- aparelhos

/**
 * O app chama ao abrir (com login e permissão concedida) e quando o token muda. Um token e uma
 * instalação pertencem a um único registro: se o aparelho trocou de conta, o registro antigo sai.
 */
export const registerDevice = mutation({
  args: {
    token: v.string(),
    installationId: v.string(),
    platform: v.union(v.literal('ios'), v.literal('android')),
    locale: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    if (!TOKEN_PATTERN.test(args.token) || args.token.length > 200) fail('INVALID_PUSH_TOKEN');
    if (args.installationId.length < 8 || args.installationId.length > 100) {
      fail('INVALID_INSTALLATION');
    }
    const locale = args.locale?.slice(0, 20);

    const identity = await ctx.auth.getUserIdentity();
    const sessionId =
      typeof identity?.sid === 'string'
        ? (ctx.db.normalizeId('authSessions', identity.sid) ?? undefined)
        : undefined;

    const byToken = await ctx.db
      .query('pushDevices')
      .withIndex('by_token', (q) => q.eq('token', args.token))
      .take(20);
    const byInstallation = await ctx.db
      .query('pushDevices')
      .withIndex('by_installation', (q) => q.eq('installationId', args.installationId))
      .take(20);
    const existing = new Map([...byToken, ...byInstallation].map((row) => [row._id, row]));

    // Nada mudou: não escreve (o app registra a cada abertura).
    const [only] = existing.values();
    if (
      existing.size === 1 &&
      only.userId === user._id &&
      only.token === args.token &&
      only.installationId === args.installationId &&
      only.sessionId === sessionId &&
      only.platform === args.platform &&
      only.locale === locale
    ) {
      return;
    }

    await consumeRateLimit(ctx, 'pushRegister', user._id);
    await Promise.all([...existing.keys()].map((id) => ctx.db.delete(id)));
    const now = Date.now();
    await ctx.db.insert('pushDevices', {
      userId: user._id,
      token: args.token,
      installationId: args.installationId,
      sessionId,
      platform: args.platform,
      locale,
      createdAt: now,
      updatedAt: now,
    });
  },
});

/** Logout no app (chamado antes de descartar a sessão) ou push desligado. */
export const unregisterDevice = mutation({
  args: { installationId: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return;
    const rows = await ctx.db
      .query('pushDevices')
      .withIndex('by_installation', (q) => q.eq('installationId', args.installationId))
      .take(20);
    await Promise.all(
      rows.filter((row) => row.userId === user._id).map((row) => ctx.db.delete(row._id))
    );
  },
});

// ---------------------------------------------------------------- envio

/**
 * Envia um push para todos os aparelhos da pessoa. Chamado de dentro de mutations: a entrega
 * só é agendada se a transação confirmar. Conta suspensa ou demo da revisão das lojas não recebe.
 * Retorna quantos aparelhos vão receber.
 */
export async function sendPushToUser(
  ctx: MutationCtx,
  userId: Id<'users'>,
  /** Mensagem pronta, ou montada por aparelho no idioma dele. */
  message: PushMessage | ((locale: string | undefined) => PushMessage)
): Promise<number> {
  const user = await ctx.db.get(userId);
  if (!user || user.suspendedAt || user.isReviewerDemo) return 0;

  const devices = await ctx.db
    .query('pushDevices')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .take(50);
  if (devices.length === 0) return 0;

  const deliveries: Delivery[] = devices.map((device) => ({
    deviceId: device._id,
    token: device.token,
    message: typeof message === 'function' ? message(device.locale) : message,
  }));
  await ctx.scheduler.runAfter(0, internal.push.deliver, { deliveries, attempt: 0 });
  return devices.length;
}

interface ExpoTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

/** POST no Expo em lotes de 100. Falha de rede, 429 ou 5xx: tenta de novo com espera crescente. */
export const deliver = internalAction({
  args: { deliveries: v.array(deliveryValidator), attempt: v.number() },
  handler: async (ctx, { deliveries, attempt }) => {
    const tickets: { ticketId: string; deviceId: Id<'pushDevices'>; token: string }[] = [];
    const deadDevices: { deviceId: Id<'pushDevices'>; token: string }[] = [];
    const retry: Delivery[] = [];

    for (let i = 0; i < deliveries.length; i += SEND_BATCH) {
      const batch = deliveries.slice(i, i + SEND_BATCH);
      const body = batch.map(({ token, message }) => ({
        to: token,
        title: message.title,
        body: message.body,
        data: message.data ?? {},
        sound: 'default',
        priority: 'high',
        ...(message.channelId ? { channelId: message.channelId } : {}),
        ...(message.badge !== undefined ? { badge: message.badge } : {}),
      }));

      let response: Response;
      try {
        response = await fetch(EXPO_SEND_URL, {
          method: 'POST',
          headers: expoHeaders(),
          body: JSON.stringify(body),
        });
      } catch (error) {
        console.warn('Expo push: falha de rede', error);
        retry.push(...batch);
        continue;
      }

      if (response.status === 429 || response.status >= 500) {
        console.warn(`Expo push: HTTP ${response.status}`);
        retry.push(...batch);
        continue;
      }
      const json = (await response.json().catch(() => null)) as {
        data?: ExpoTicket[];
        errors?: unknown;
      } | null;
      if (!response.ok || !Array.isArray(json?.data)) {
        // Erro do pedido inteiro (credencial, formato): tentar de novo não resolve.
        console.error(`Expo push: HTTP ${response.status}`, JSON.stringify(json?.errors ?? json));
        continue;
      }

      json.data.forEach((ticket, index) => {
        const delivery = batch[index];
        if (!delivery) return;
        if (ticket.status === 'ok' && ticket.id) {
          tickets.push({ ticketId: ticket.id, deviceId: delivery.deviceId, token: delivery.token });
        } else if (ticket.details?.error === 'DeviceNotRegistered') {
          deadDevices.push({ deviceId: delivery.deviceId, token: delivery.token });
        } else if (ticket.details?.error === 'MessageRateExceeded') {
          retry.push(delivery);
        } else {
          console.warn('Expo push: ticket com erro', ticket.details?.error, ticket.message);
        }
      });
    }

    if (tickets.length > 0 || deadDevices.length > 0) {
      await ctx.runMutation(internal.push.recordTickets, { tickets, deadDevices });
    }
    if (retry.length > 0 && attempt + 1 < MAX_ATTEMPTS) {
      await ctx.scheduler.runAfter(30_000 * 2 ** attempt, internal.push.deliver, {
        deliveries: retry,
        attempt: attempt + 1,
      });
    } else if (retry.length > 0) {
      console.error(`Expo push: ${retry.length} envios desistidos após ${MAX_ATTEMPTS} tentativas`);
    }
  },
});

const deviceRefValidator = v.object({ deviceId: v.id('pushDevices'), token: v.string() });

/** Apaga o aparelho só se ele ainda tem o mesmo token (pode ter se registrado de novo). */
async function deleteDeadDevices(
  ctx: MutationCtx,
  dead: { deviceId: Id<'pushDevices'>; token: string }[]
) {
  for (const { deviceId, token } of dead) {
    const device = await ctx.db.get(deviceId);
    if (device && device.token === token) await ctx.db.delete(deviceId);
  }
}

export const recordTickets = internalMutation({
  args: {
    tickets: v.array(
      v.object({ ticketId: v.string(), deviceId: v.id('pushDevices'), token: v.string() })
    ),
    deadDevices: v.array(deviceRefValidator),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    await Promise.all(
      args.tickets.map((ticket) => ctx.db.insert('pushTickets', { ...ticket, createdAt: now }))
    );
    await deleteDeadDevices(ctx, args.deadDevices);
  },
});

// ---------------------------------------------------------------- recibos

export const ticketsAwaitingReceipt = internalQuery({
  args: { before: v.number() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query('pushTickets')
      .withIndex('by_created', (q) => q.lt('createdAt', args.before))
      .take(1000);
  },
});

export const settleTickets = internalMutation({
  args: {
    ticketIds: v.array(v.id('pushTickets')),
    deadDevices: v.array(deviceRefValidator),
  },
  handler: async (ctx, args) => {
    await Promise.all(args.ticketIds.map((id) => ctx.db.delete(id)));
    await deleteDeadDevices(ctx, args.deadDevices);
  },
});

/**
 * Cron: lê os recibos dos tickets com mais de 15 min. `DeviceNotRegistered` (app desinstalado,
 * token trocado) apaga o aparelho. Ticket sem recibo fica para a próxima rodada até fazer 24 h.
 */
export const checkReceipts = internalAction({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const tickets = await ctx.runQuery(internal.push.ticketsAwaitingReceipt, {
      before: now - RECEIPT_DELAY_MS,
    });
    if (tickets.length === 0) return;

    const settled: Id<'pushTickets'>[] = [];
    const deadDevices: { deviceId: Id<'pushDevices'>; token: string }[] = [];

    for (let i = 0; i < tickets.length; i += RECEIPTS_BATCH) {
      const batch = tickets.slice(i, i + RECEIPTS_BATCH);
      let receipts: Record<string, ExpoTicket> | undefined;
      try {
        const response = await fetch(EXPO_RECEIPTS_URL, {
          method: 'POST',
          headers: expoHeaders(),
          body: JSON.stringify({ ids: batch.map((ticket) => ticket.ticketId) }),
        });
        if (response.ok) {
          receipts = ((await response.json()) as { data?: Record<string, ExpoTicket> }).data;
        } else {
          console.warn(`Expo receipts: HTTP ${response.status}`);
        }
      } catch (error) {
        console.warn('Expo receipts: falha de rede', error);
      }

      for (const ticket of batch) {
        const receipt = receipts?.[ticket.ticketId];
        if (receipt) {
          settled.push(ticket._id);
          if (receipt.status === 'error') {
            if (receipt.details?.error === 'DeviceNotRegistered') {
              deadDevices.push({ deviceId: ticket.deviceId, token: ticket.token });
            } else {
              console.warn('Expo receipt com erro', receipt.details?.error, receipt.message);
            }
          }
        } else if (ticket.createdAt < now - TICKET_MAX_AGE_MS) {
          settled.push(ticket._id);
        }
      }
    }

    if (settled.length > 0 || deadDevices.length > 0) {
      await ctx.runMutation(internal.push.settleTickets, { ticketIds: settled, deadDevices });
    }
  },
});

// ---------------------------------------------------------------- teste

/**
 * Push de teste para uma pessoa, rodado pelo painel do Convex ou pela CLI:
 * `npx convex run push:sendTest '{"userId":"..."}'`.
 */
export const sendTest = internalMutation({
  args: {
    userId: v.id('users'),
    title: v.optional(v.string()),
    body: v.optional(v.string()),
    url: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    return await sendPushToUser(ctx, args.userId, {
      title: args.title ?? 'Nossa UFSC',
      body: args.body ?? 'Push de teste funcionando 🎉',
      data: args.url ? { url: args.url } : undefined,
    });
  },
});

function expoHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  // Opcional: com "Enhanced Push Security" ligado no Expo, só envia quem tem o token.
  const accessToken = process.env.EXPO_ACCESS_TOKEN;
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  return headers;
}

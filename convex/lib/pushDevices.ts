import type { MutationCtx } from '../_generated/server';
import type { Id } from '../_generated/dataModel';

/** Logout ou sessão vencida: o aparelho daquela sessão para de receber push. */
export async function deleteDevicesForSession(ctx: MutationCtx, sessionId: Id<'authSessions'>) {
  const devices = await ctx.db
    .query('pushDevices')
    .withIndex('by_session', (q) => q.eq('sessionId', sessionId))
    .take(50);
  await Promise.all(devices.map((device) => ctx.db.delete(device._id)));
}

/** Suspensão ou exclusão da conta: nenhum aparelho da pessoa recebe mais nada. */
export async function deleteDevicesForUser(ctx: MutationCtx, userId: Id<'users'>) {
  const devices = await ctx.db
    .query('pushDevices')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .take(100);
  await Promise.all(devices.map((device) => ctx.db.delete(device._id)));
}

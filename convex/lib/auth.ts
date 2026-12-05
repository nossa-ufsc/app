import type { MutationCtx, QueryCtx } from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';
import { fail } from './community';

type DbCtx = QueryCtx | MutationCtx;

/**
 * Formata um nome completo vindo do CAGR (geralmente em CAIXA ALTA) para um
 * nome de exibição agradável (Primeiro + Último nome em Title Case).
 */
export function formatDefaultDisplayName(fullName: string): string {
  const parts = fullName
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const lower = word.toLowerCase();
      if (['de', 'da', 'do', 'dos', 'das', 'e'].includes(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    });

  if (parts.length === 0) return 'Estudante UFSC';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1]}`;
}

async function loadIdentityUser(ctx: DbCtx): Promise<Doc<'users'> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity?.subject) return null;

  const userId = ctx.db.normalizeId('users', identity.subject);
  if (!userId) return null;

  // O JWT vale 1 h sozinho: conferir a sessão (`sid`) faz o logout/revogação valer na
  // hora. Todo JWT emitido por `authActions` leva `sid`; sem ele, não é nosso.
  const sessionId =
    typeof identity.sid === 'string' ? ctx.db.normalizeId('authSessions', identity.sid) : null;
  if (!sessionId) return null;
  const session = await ctx.db.get(sessionId);
  if (!session || session.revokedAt || session.expiresAt < Date.now() || session.userId !== userId)
    return null;

  return await ctx.db.get(userId);
}

/**
 * Obtém o usuário autenticado a partir do JWT validado pelo Convex (`sub` = `users._id`).
 * Conta suspensa conta como deslogada.
 */
export async function getCurrentUser(ctx: DbCtx): Promise<Doc<'users'> | null> {
  const user = await loadIdentityUser(ctx);
  return user && !user.suspendedAt ? user : null;
}

export async function requireCurrentUser(ctx: DbCtx): Promise<Doc<'users'>> {
  const user = await loadIdentityUser(ctx);
  if (!user) {
    throw new Error('UNAUTHENTICATED: Faça login com sua conta UFSC para continuar.');
  }
  if (user.suspendedAt) fail('ACCOUNT_SUSPENDED');
  return user;
}

export interface PublicUserProfile {
  _id: Id<'users'>;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  course: string | null;
  campus: Doc<'users'>['campus'] | null;
  socialLinks: Doc<'users'>['socialLinks'] | null;
  badges: string[];
  createdAt: number;
}

/**
 * Converte um documento `users` para a visão pública segura — nunca expõe
 * `enrollmentNumber` nem redes sociais quando `privacy.showSocials` é falso.
 */
export async function toPublicUser(
  ctx: DbCtx,
  user: Doc<'users'>,
  options?: { includePrivateSocials?: boolean }
): Promise<PublicUserProfile> {
  const avatarUrl = user.avatarStorageId ? await ctx.storage.getUrl(user.avatarStorageId) : null;
  const showSocials = options?.includePrivateSocials || user.privacy.showSocials;

  return {
    _id: user._id,
    displayName: user.displayName,
    avatarUrl,
    bio: user.bio ?? null,
    course: user.course ?? null,
    campus: user.campus ?? null,
    socialLinks: showSocials ? (user.socialLinks ?? null) : null,
    badges: user.badges,
    createdAt: user.createdAt,
  };
}

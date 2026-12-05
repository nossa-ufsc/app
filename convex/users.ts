import { action, internalMutation, mutation, query, type MutationCtx } from './_generated/server';
import { deletePostRevisions } from './posts';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { v } from 'convex/values';
import {
  getCurrentUser,
  requireCurrentUser,
  toPublicUser,
  type PublicUserProfile,
} from './lib/auth';
import { adjustCommentsCount, computeHotScore, fail } from './lib/community';
import { consumeRateLimit, GLOBAL_KEY } from './lib/rateLimit';
import { claimUpload, isUploadRejection, releaseUpload } from './lib/uploads';
import { isValidImage } from './lib/verifyAttachment';
import { IMAGE_TYPES } from './lib/attachmentRules';
import { generateUploadUrl } from './uploads';
import { revokeAllSessions } from './authInternal';
import { removeAttendee } from './lib/attendance';
import { dropAdoption } from './gradeSchemes';
import { loadStoredImage, moderateImage, moderateText, type ModerationResult } from './moderation';
import { socialLinksValidator, userPrivacyValidator } from './validators';

export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const publicProfile = await toPublicUser(ctx, user, { includePrivateSocials: true });

    return {
      ...publicProfile,
      fullName: user.fullName,
      privacy: user.privacy,
      acceptedGuidelinesAt: user.acceptedGuidelinesAt ?? null,
      attendanceNoticeAt: user.attendanceNoticeAt ?? null,
      profileCompletedAt: user.profileCompletedAt ?? null,
      pushPrefs: {
        replies: user.pushPrefs?.replies !== false,
        votes: user.pushPrefs?.votes !== false,
        classroom: user.pushPrefs?.classroom !== false,
      },
    };
  },
});

/**
 * Perfil de outra pessoa, só para quem está logado. Quem me bloqueou some (`null`, o app
 * mostra "não encontrado"); quem eu bloqueei continua aparecendo, para eu poder desbloquear.
 */
export const getPublicProfile = query({
  args: { userId: v.id('users') },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return null;
    const user = await ctx.db.get(args.userId);
    if (!user || user.suspendedAt) return null;
    if (user._id !== viewer._id) {
      const blockedMe = await ctx.db
        .query('blocks')
        .withIndex('by_pair', (q) => q.eq('blockerId', user._id).eq('blockedUserId', viewer._id))
        .first();
      if (blockedMe) return null;
    }
    return await toPublicUser(ctx, user);
  },
});

export const generateAvatarUploadUrl = mutation({
  args: {},
  handler: async (ctx) => generateUploadUrl(ctx),
});

// ------------------------------------------------------------------ perfil

const DISPLAY_NAME_MIN = 2;
const DISPLAY_NAME_MAX = 60;
const BIO_MAX = 240;

/**
 * Nomes que fingiriam ser a universidade, o app ou a moderação. Comparados sem acento
 * e sem caixa, como palavra inteira.
 */
const RESERVED_NAME = new RegExp(
  `\\b(${[
    'ufsc',
    'reitoria',
    'reitor',
    'nossa ufsc',
    'admin',
    'administrador',
    'administracao',
    'moderador',
    'moderacao',
    'suporte',
    'oficial',
    'equipe',
    'prograd',
    'prae',
    'setic',
    'dae',
  ].join('|')})\\b`
);

const normalizeName = (name: string) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Redes sociais guardadas só como handle: o app monta a URL com o domínio fixo da rede,
 * então um "Instagram" nunca abre outro site.
 */
type SocialLinks = NonNullable<Doc<'users'>['socialLinks']>;

const SOCIAL_HANDLE: Record<keyof SocialLinks, RegExp> = {
  instagram: /^[A-Za-z0-9._-]{1,40}$/,
  twitter: /^[A-Za-z0-9._-]{1,40}$/,
  github: /^[A-Za-z0-9._-]{1,40}$/,
  linkedin: /^[A-Za-z0-9_-]{3,100}$/,
  lattes: /^\d{10,20}$/,
};

function normalizeSocialLinks(links: SocialLinks) {
  const clean: SocialLinks = {};
  for (const [platform, pattern] of Object.entries(SOCIAL_HANDLE) as [
    keyof SocialLinks,
    RegExp,
  ][]) {
    const handle = links[platform]?.trim().replace(/^@+/, '');
    if (!handle) continue;
    if (!pattern.test(handle)) fail('INVALID_SOCIAL', { platform });
    clean[platform] = handle;
  }
  return clean;
}

const profileArgs = {
  displayName: v.optional(v.string()),
  bio: v.optional(v.string()),
  avatarStorageId: v.optional(v.id('_storage')),
  /** Miniatura do avatar novo (`AVATAR_THUMB_SIDE`), feita no app. */
  avatarThumbStorageId: v.optional(v.id('_storage')),
  clearAvatar: v.optional(v.boolean()),
  socialLinks: v.optional(socialLinksValidator),
  privacy: v.optional(userPrivacyValidator),
  markProfileCompleted: v.optional(v.boolean()),
};

/**
 * Valida a edição, gasta as fichas de rate limit e reserva o avatar novo. Diz o que
 * precisa passar pela moderação (só texto que mudou e avatar novo).
 */
export const beginProfileUpdate = internalMutation({
  args: profileArgs,
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    await consumeRateLimit(ctx, 'profile', user._id);

    const patch: {
      displayName?: string;
      bio?: string;
      socialLinks?: SocialLinks;
      privacy?: Doc<'users'>['privacy'];
      profileCompletedAt?: number;
    } = {};

    if (args.displayName !== undefined) {
      const name = args.displayName.trim().replace(/\s+/g, ' ');
      if (name.length < DISPLAY_NAME_MIN || name.length > DISPLAY_NAME_MAX)
        fail('DISPLAY_NAME_LENGTH');
      if (RESERVED_NAME.test(normalizeName(name))) fail('RESERVED_NAME');
      if (name !== user.displayName) patch.displayName = name;
    }

    if (args.bio !== undefined) {
      const bio = args.bio.trim();
      if (bio.length > BIO_MAX) fail('BIO_LENGTH');
      if (bio !== (user.bio ?? '')) patch.bio = bio;
    }

    if (args.socialLinks !== undefined) patch.socialLinks = normalizeSocialLinks(args.socialLinks);
    if (args.privacy !== undefined) patch.privacy = args.privacy;
    if (args.markProfileCompleted && !user.profileCompletedAt)
      patch.profileCompletedAt = Date.now();

    const newAvatar =
      !args.clearAvatar && args.avatarStorageId && args.avatarStorageId !== user.avatarStorageId
        ? args.avatarStorageId
        : undefined;
    if (newAvatar) await claimUpload(ctx, newAvatar, user._id, 'avatar');
    // Miniatura só vem junto de um avatar novo.
    if (args.avatarThumbStorageId && !newAvatar) fail('INVALID_IMAGE');
    const newAvatarThumb = newAvatar ? args.avatarThumbStorageId : undefined;
    if (newAvatarThumb) await claimUpload(ctx, newAvatarThumb, user._id, 'avatarThumb');

    const textToModerate = [patch.displayName, patch.bio].filter(Boolean).join('\n');
    if (textToModerate || newAvatar) {
      await consumeRateLimit(ctx, 'moderation', user._id);
      await consumeRateLimit(ctx, 'moderationGlobal', GLOBAL_KEY);
    }

    return { patch, newAvatar, newAvatarThumb, clearAvatar: !!args.clearAvatar, textToModerate };
  },
});

const profilePatchValidator = v.object({
  displayName: v.optional(v.string()),
  bio: v.optional(v.string()),
  socialLinks: v.optional(socialLinksValidator),
  privacy: v.optional(userPrivacyValidator),
  profileCompletedAt: v.optional(v.number()),
});

export const applyProfileUpdate = internalMutation({
  args: {
    userId: v.id('users'),
    patch: profilePatchValidator,
    newAvatar: v.optional(v.id('_storage')),
    newAvatarThumb: v.optional(v.id('_storage')),
    clearAvatar: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user || user.suspendedAt) {
      if (args.newAvatar) await releaseUpload(ctx, args.newAvatar);
      if (args.newAvatarThumb) await releaseUpload(ctx, args.newAvatarThumb);
      return fail(user?.suspendedAt ? 'ACCOUNT_SUSPENDED' : 'NOT_FOUND');
    }
    const patch: Partial<Doc<'users'>> = {
      ...args.patch,
      ...(args.patch.bio !== undefined ? { bio: args.patch.bio || undefined } : {}),
    };

    if (args.clearAvatar || args.newAvatar) {
      if (user.avatarStorageId) await releaseUpload(ctx, user.avatarStorageId);
      if (user.avatarThumbStorageId) await releaseUpload(ctx, user.avatarThumbStorageId);
      // Avatar novo sem miniatura (versão antiga do app) limpa a miniatura antiga.
      patch.avatarStorageId = args.clearAvatar ? undefined : args.newAvatar;
      patch.avatarThumbStorageId = args.clearAvatar ? undefined : args.newAvatarThumb;
    }

    await ctx.db.patch(user._id, { ...patch, updatedAt: Date.now() });
    const updated = await ctx.db.get(user._id);
    return updated ? await toPublicUser(ctx, updated, { includePrivateSocials: true }) : null;
  },
});

export const discardAvatar = internalMutation({
  args: { storageId: v.id('_storage') },
  handler: async (ctx, args) => {
    await releaseUpload(ctx, args.storageId);
  },
});

/**
 * Edita o perfil. Nome, bio e avatar novos passam pela mesma moderação dos posts; se
 * reprovar, nada é salvo e o app mostra a regra.
 */
export const updateProfile = action({
  args: profileArgs,
  handler: async (
    ctx,
    args
  ): Promise<
    { ok: true; profile: PublicUserProfile | null } | { ok: false; moderation: ModerationResult }
  > => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error('UNAUTHENTICATED');
    let prepared;
    try {
      prepared = await ctx.runMutation(internal.users.beginProfileUpdate, args);
    } catch (error) {
      if (!isUploadRejection(error)) throw error;
      const sent = [args.avatarStorageId, args.avatarThumbStorageId].filter(
        (id): id is Id<'_storage'> => !!id
      );
      if (sent.length > 0) {
        await ctx.runMutation(internal.uploads.discardUnclaimed, { storageIds: sent });
      }
      throw error;
    }

    let verdict: ModerationResult = { allowed: true };
    if (prepared.textToModerate) verdict = await moderateText(prepared.textToModerate);
    const newFiles = [prepared.newAvatar, prepared.newAvatarThumb].filter(
      (id): id is Id<'_storage'> => !!id
    );
    const discardNewFiles = async () => {
      for (const storageId of newFiles) {
        await ctx.runMutation(internal.users.discardAvatar, { storageId });
      }
    };
    // Os bytes têm que ser imagem de verdade, e a miniatura passa pela moderação como a
    // foto: é ela que aparece para todo mundo nas listas.
    for (const storageId of newFiles) {
      const blob = await ctx.storage.get(storageId);
      // O tipo declarado já foi conferido no claim; aqui basta ser JPEG, PNG ou WebP.
      const valid =
        !!blob &&
        (await Promise.all(IMAGE_TYPES.map((type) => isValidImage(blob, type)))).some(Boolean);
      if (!valid) {
        await discardNewFiles();
        fail('INVALID_IMAGE');
      }
    }
    if (verdict.allowed && newFiles.length > 0) {
      const images = await Promise.all(newFiles.map((id) => loadStoredImage(ctx.storage, id)));
      const verdicts = await Promise.all(
        images.flatMap((image) => (image ? [moderateImage(image)] : []))
      );
      verdict = verdicts.find((result) => !result.allowed) ?? verdict;
    }
    if (!verdict.allowed) {
      await discardNewFiles();
      return { ok: false, moderation: verdict };
    }

    const profile = await ctx.runMutation(internal.users.applyProfileUpdate, {
      userId: identity.subject as Id<'users'>,
      patch: prepared.patch,
      newAvatar: prepared.newAvatar,
      newAvatarThumb: prepared.newAvatarThumb,
      clearAvatar: prepared.clearAvatar,
    });
    return { ok: true, profile };
  },
});

/** Liga/desliga uma categoria de push da comunidade (Ajustes → Notificações). */
export const setPushPref = mutation({
  args: {
    category: v.union(v.literal('replies'), v.literal('votes'), v.literal('classroom')),
    enabled: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    await consumeRateLimit(ctx, 'profile', user._id);
    await ctx.db.patch(user._id, {
      pushPrefs: { ...user.pushPrefs, [args.category]: args.enabled },
      updatedAt: Date.now(),
    });
  },
});

export const acceptGuidelines = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    if (user.acceptedGuidelinesAt) {
      return { acceptedGuidelinesAt: user.acceptedGuidelinesAt };
    }
    await consumeRateLimit(ctx, 'guidelines', user._id);
    const now = Date.now();
    await ctx.db.patch(user._id, {
      acceptedGuidelinesAt: now,
      updatedAt: now,
    });
    return { acceptedGuidelinesAt: now };
  },
});

// ------------------------------------------------------------ excluir conta

/**
 * Exclui a conta (exigência da App Store e da Play Store, e direito previsto na LGPD).
 * Encerra as sessões na hora e apaga o resto em lotes (`purgeUserData`): perfil,
 * matrículas, votos, salvos, bloqueios, arquivos; posts e comentários ficam como
 * "[removido]" para não quebrar as conversas dos outros; eventos aprovados ficam sem
 * imagem e sem o nome de quem criou.
 */
export const deleteAccount = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    await consumeRateLimit(ctx, 'deleteAccount', user._id);

    await revokeAllSessions(ctx, user._id);

    // Some das listas na hora; os dados saem em seguida.
    await ctx.db.patch(user._id, { suspendedAt: Date.now() });
    await ctx.scheduler.runAfter(0, internal.users.purgeUserData, { userId: user._id });
  },
});

const PURGE_BATCH = 100;

async function removeVote(ctx: MutationCtx, vote: Doc<'votes'>) {
  await ctx.db.delete(vote._id);
  if (vote.targetType === 'post') {
    const postId = ctx.db.normalizeId('posts', vote.targetId);
    const post = postId ? await ctx.db.get(postId) : null;
    if (!post) return;
    const upvotesCount = Math.max(0, post.upvotesCount - 1);
    await ctx.db.patch(post._id, {
      upvotesCount,
      hotScore: computeHotScore(upvotesCount, post.commentsCount, post.createdAt),
    });
  } else {
    const commentId = ctx.db.normalizeId('comments', vote.targetId);
    const comment = commentId ? await ctx.db.get(commentId) : null;
    if (comment) {
      await ctx.db.patch(comment._id, { upvotesCount: Math.max(0, comment.upvotesCount - 1) });
    }
  }
}
const purgeStage = v.union(
  v.literal('private'),
  v.literal('posts'),
  v.literal('comments'),
  v.literal('deadlines'),
  v.literal('gradeSchemes'),
  v.literal('events'),
  v.literal('finish')
);

/** Apaga os dados da conta em lotes, etapa por etapa, e se reagenda até acabar. */
export const purgeUserData = internalMutation({
  args: {
    userId: v.id('users'),
    stage: v.optional(purgeStage),
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, { userId, stage = 'private', cursor = null }) => {
    const next = (nextStage: typeof stage, nextCursor: string | null = null) =>
      ctx.scheduler.runAfter(0, internal.users.purgeUserData, {
        userId,
        stage: nextStage,
        cursor: nextCursor,
      });
    // Posts levam o histórico de edição junto (até 20 versões cada): lote menor.
    const page = { numItems: stage === 'posts' ? 20 : PURGE_BATCH, cursor };

    if (stage === 'private') {
      // Dados só da pessoa: apagados de vez (cada lote encolhe a consulta seguinte).
      const rows = [
        ...(await ctx.db
          .query('enrollments')
          .withIndex('by_user_semester', (q) => q.eq('userId', userId))
          .take(PURGE_BATCH)),
        ...(await ctx.db
          .query('savedPosts')
          .withIndex('by_user_saved', (q) => q.eq('userId', userId))
          .take(PURGE_BATCH)),
        ...(await ctx.db
          .query('blocks')
          .withIndex('by_pair', (q) => q.eq('blockerId', userId))
          .take(PURGE_BATCH)),
        ...(await ctx.db
          .query('pushDevices')
          .withIndex('by_user', (q) => q.eq('userId', userId))
          .take(PURGE_BATCH)),
        ...(await ctx.db
          .query('notifications')
          .withIndex('by_recipient', (q) => q.eq('recipientId', userId))
          .take(PURGE_BATCH)),
      ];
      await Promise.all(rows.map((row) => ctx.db.delete(row._id)));
      // Votos e confirmações descontam dos contadores, como desfazer o voto no app.
      const votes = await ctx.db
        .query('votes')
        .withIndex('by_user_target', (q) => q.eq('userId', userId))
        .take(PURGE_BATCH);
      for (const vote of votes) await removeVote(ctx, vote);
      const confirmations = await ctx.db
        .query('sharedDeadlineConfirmations')
        .withIndex('by_user', (q) => q.eq('userId', userId))
        .take(PURGE_BATCH);
      for (const confirmation of confirmations) {
        await ctx.db.delete(confirmation._id);
        const deadline = await ctx.db.get(confirmation.deadlineId);
        if (deadline) {
          await ctx.db.patch(deadline._id, {
            confirmationsCount: Math.max(0, deadline.confirmationsCount - 1),
          });
        }
      }
      // Presenças em eventos: em série, porque cada uma desconta dos mesmos contadores.
      const attendance = await ctx.db
        .query('eventAttendees')
        .withIndex('by_user', (q) => q.eq('userId', userId))
        .take(PURGE_BATCH);
      for (const row of attendance) await removeAttendee(ctx, row);
      const uploads = await ctx.db
        .query('uploads')
        .withIndex('by_owner', (q) => q.eq('ownerId', userId))
        .take(PURGE_BATCH);
      for (const upload of uploads) await releaseUpload(ctx, upload.storageId);
      // Sugestões de pesos que a pessoa usava: desconta do contador de cada uma.
      const adoptions = await ctx.db
        .query('gradeSchemeAdoptions')
        .withIndex('by_user_class', (q) => q.eq('userId', userId))
        .take(PURGE_BATCH);
      for (const adoption of adoptions) await dropAdoption(ctx, adoption);
      const left = rows.length + votes.length + confirmations.length + adoptions.length;
      await next(left + attendance.length + uploads.length > 0 ? 'private' : 'posts');
      return;
    }

    // Conteúdo público: some das listas e perde o texto, mas a conversa dos outros fica.
    if (stage === 'posts') {
      const result = await ctx.db
        .query('posts')
        .withIndex('by_author', (q) => q.eq('authorId', userId))
        .paginate(page);
      for (const post of result.page) {
        await ctx.db.patch(post._id, {
          status: 'deleted',
          title: '',
          body: '',
          bodyText: undefined,
          linkPreview: undefined,
          imageStorageId: undefined,
          attachments: undefined,
          updatedAt: Date.now(),
        });
        // As versões anteriores também são texto da pessoa.
        await deletePostRevisions(ctx, post._id);
      }
      await (result.isDone ? next('comments') : next('posts', result.continueCursor));
      return;
    }

    if (stage === 'comments') {
      const result = await ctx.db
        .query('comments')
        .withIndex('by_author', (q) => q.eq('authorId', userId))
        .paginate(page);
      for (const comment of result.page) {
        if (comment.status === 'deleted' && !comment.body) continue;
        await ctx.db.patch(comment._id, { status: 'deleted', body: '', updatedAt: Date.now() });
        // Oculto por denúncia já tinha saído do contador.
        if (comment.status === 'active') await adjustCommentsCount(ctx, comment.postId, -1);
      }
      await (result.isDone ? next('deadlines') : next('comments', result.continueCursor));
      return;
    }

    if (stage === 'deadlines') {
      const result = await ctx.db
        .query('sharedDeadlines')
        .withIndex('by_creator', (q) => q.eq('createdBy', userId))
        .paginate(page);
      for (const deadline of result.page) {
        await ctx.db.patch(deadline._id, { status: 'deleted', description: undefined });
      }
      await (result.isDone ? next('gradeSchemes') : next('deadlines', result.continueCursor));
      return;
    }

    // Sugestões de pesos: saem e perdem o texto (os nomes das avaliações são da pessoa).
    if (stage === 'gradeSchemes') {
      const result = await ctx.db
        .query('gradeSchemes')
        .withIndex('by_creator_class', (q) => q.eq('createdBy', userId))
        .paginate(page);
      for (const scheme of result.page) {
        if (scheme.status === 'deleted' && scheme.items.length === 0) continue;
        await ctx.db.patch(scheme._id, {
          status: 'deleted',
          items: [],
          fingerprint: '',
          updatedAt: Date.now(),
        });
      }
      await (result.isDone ? next('events') : next('gradeSchemes', result.continueCursor));
      return;
    }

    // A imagem já saiu com os uploads (etapa `private`). Pendente ou recusado nunca foi
    // público: apagado. Aprovado fica (outros confirmaram presença), sem imagem nem autor.
    if (stage === 'events') {
      // Cada evento sai do índice `by_creator` ao ser tratado: basta reler o começo.
      const rows = await ctx.db
        .query('events')
        .withIndex('by_creator', (q) => q.eq('createdByUserId', userId))
        .take(PURGE_BATCH);
      for (const event of rows) {
        if (event.status === 'approved') {
          await ctx.db.patch(event._id, {
            imageStorageId: undefined,
            createdByUserId: undefined,
            createdBy: { name: 'Conta excluída' },
            updatedAt: Date.now(),
          });
        } else {
          await ctx.db.delete(event._id);
        }
      }
      await next(rows.length > 0 ? 'events' : 'finish');
      return;
    }

    // Fim: o documento do usuário vira um marcador anônimo (o id continua válido para
    // os comentários "[removido]"), sem nome, matrícula, curso ou redes.
    const user = await ctx.db.get(userId);
    if (!user) return;
    await ctx.db.replace(userId, {
      enrollmentNumber: `deleted:${userId}`,
      fullName: '',
      displayName: 'Conta excluída',
      privacy: { showSocials: false, showInClassmates: false },
      badges: [],
      suspendedAt: user.suspendedAt ?? Date.now(),
      createdAt: user.createdAt,
      updatedAt: Date.now(),
    });
  },
});

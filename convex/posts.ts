import { paginationOptsValidator } from 'convex/server';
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
  canAccessPost,
  canParticipateInCampus,
  clampPage,
  computeHotScore,
  createAuthorLoader,
  fail,
  GENERAL_FLAIRS,
  getBlockedIds,
  isBlockedEitherWay,
  getEnrollment,
  hasVoted,
  LIMITS,
  requirePostAccess,
  SUBJECT_FLAIRS,
  truncate,
} from './lib/community';
import { consumeModerationBudget, consumeRateLimit, tryConsumeRateLimit } from './lib/rateLimit';
import { notify, POST_MILESTONES, reachedMilestone } from './notifications';
import {
  attachmentStorageIds,
  claimUpload,
  isUploadRejection,
  postStorageIds,
  releaseUpload,
} from './lib/uploads';
import {
  ATTACHMENT_LIMITS,
  DOCUMENT_TYPES,
  documentExtension,
  sanitizeFileName,
} from './lib/attachmentRules';
import { isValidDocument, isValidImage } from './lib/verifyAttachment';
import { generateUploadUrl } from './uploads';
import { campusValidator, linkPreviewValidator, postAttachmentValidator } from './validators';
import { extractLinks, LINK_LIMITS } from './lib/links';
import { MARKDOWN_LIMITS } from './lib/markdown';
import { prepareMarkdown, type PreparedMarkdown } from './lib/markdownParse';
import { inspectLinks } from './lib/linkSafety';
import { moderateImage, moderateText, type ModerationResult } from './moderation';

const sortValidator = v.union(v.literal('hot'), v.literal('new'));

/** Flairs da sala que avisam a turma por push. */
const CLASS_PUSH_FLAIRS = ['avisos', 'provas'];

/** URLs das imagens (a antiga `imageStorageId` primeiro) e dos documentos do post. */
async function presentAttachments(
  ctx: QueryCtx,
  post: Doc<'posts'>,
  { compact = false }: { compact?: boolean } = {}
) {
  const attachments = post.attachments ?? [];
  const imageIds = [
    ...(post.imageStorageId ? [post.imageStorageId] : []),
    ...attachments.filter((a) => a.kind === 'image').map((a) => a.storageId),
  ];
  const thumbId = attachments.find((a) => a.kind === 'image')?.thumbStorageId;
  const fileAttachments = attachments.filter((a) => a.kind === 'file');

  // Nas listas só precisamos da miniatura e das contagens (evita gerar todas as URLs por card).
  if (compact) {
    const thumbnail =
      (thumbId && (await ctx.storage.getUrl(thumbId))) ||
      (imageIds[0] ? await ctx.storage.getUrl(imageIds[0]) : null) ||
      null;
    return {
      images: thumbnail ? [thumbnail] : [],
      thumbnail,
      files: [] as { url: string; name: string; contentType: string; size: number }[],
      imagesCount: imageIds.length,
      filesCount: fileAttachments.length,
    };
  }

  const [thumbUrl, imageUrls, fileUrls] = await Promise.all([
    thumbId ? ctx.storage.getUrl(thumbId) : Promise.resolve(null),
    Promise.all(imageIds.map((id) => ctx.storage.getUrl(id))),
    Promise.all(fileAttachments.map((file) => ctx.storage.getUrl(file.storageId))),
  ]);

  const images = imageUrls.filter((url): url is string => Boolean(url));
  const thumbnail = thumbUrl || images[0] || null;
  const files = fileAttachments.flatMap((file, index) => {
    const url = fileUrls[index];
    if (!url) return [];
    return [
      {
        url,
        name: file.name ?? 'arquivo',
        contentType: file.contentType,
        size: file.size,
      },
    ];
  });
  return {
    images,
    thumbnail,
    files,
    imagesCount: images.length,
    filesCount: files.length,
  };
}

/**
 * Monta o post como o app exibe: autor, anexos e estado do leitor. Nas listas o corpo
 * vem cortado (`preview`) e `compact` pula as URLs extras e a consulta de salvos (o
 * marcador só aparece na tela de detalhes).
 */
async function presentPosts(
  ctx: QueryCtx,
  posts: Doc<'posts'>[],
  viewer: Doc<'users'>,
  { preview = true, compact = false }: { preview?: boolean; compact?: boolean } = {}
) {
  const viewerId = viewer._id;
  const loadAuthor = createAuthorLoader(ctx);
  const blocked = await getBlockedIds(ctx, viewerId);

  const visible = posts.filter((post) => !blocked.has(post.authorId));
  return Promise.all(
    visible.map(async (post) => {
      const [{ images, thumbnail, files, imagesCount, filesCount }, author, voted, saved] =
        await Promise.all([
          presentAttachments(ctx, post, { compact }),
          loadAuthor(post.authorId),
          hasVoted(ctx, viewerId, 'post', post._id),
          compact
            ? Promise.resolve(false)
            : ctx.db
                .query('savedPosts')
                .withIndex('by_user_post', (q) => q.eq('userId', viewerId).eq('postId', post._id))
                .unique()
                .then(Boolean),
        ]);
      return {
        _id: post._id,
        scope: post.scope,
        campus: post.campus,
        subjectCode: post.subjectCode ?? null,
        classGroup: post.classGroup ?? null,
        flair: post.flair,
        title: post.title,
        // Lista: texto puro (sem marcação, spoiler escondido). Detalhe: o markdown.
        body: preview ? truncate(post.bodyText ?? post.body, LIMITS.previewMax) : post.body,
        bodyFormat: post.bodyFormat ?? ('plain' as const),
        /** Última edição marcada (fora da janela de correção); null = nunca editado. */
        editedAt: post.editedAt ?? null,
        revision: post.revision ?? 1,
        /** Só a primeira imagem, para versões do app anteriores aos anexos. */
        imageUrl: images[0] ?? null,
        images,
        thumbnail,
        files,
        imagesCount,
        filesCount,
        linkPreview: post.linkPreview ?? null,
        upvotesCount: post.upvotesCount,
        commentsCount: post.commentsCount,
        createdAt: post.createdAt,
        author,
        isMine: post.authorId === viewerId,
        /** Autor, e o post no ar (oculto por denúncia não edita). */
        canEdit: post.authorId === viewerId && post.status === 'active',
        hasVoted: voted,
        isSaved: saved,
        /** false: fórum de outro campus, só leitura (sem comentar nem votar). */
        canParticipate: post.scope !== 'general' || canParticipateInCampus(viewer, post.campus),
      };
    })
  );
}

export type PresentedPost = Awaited<ReturnType<typeof presentPosts>>[number];

const emptyPage = { page: [], isDone: true, continueCursor: '' };

// ------------------------------------------------------------------ leitura

/**
 * Fórum geral de um campus, em alta ou recentes. Qualquer campus pode ser lido; postar,
 * comentar e votar só no de vínculo (ver `canParticipateInCampus`).
 */
export const listGeneral = query({
  args: {
    /** Campus que a pessoa está vendo; sem ele, o de vínculo. Ler é livre, postar não. */
    campus: v.optional(campusValidator),
    sort: sortValidator,
    flair: v.optional(v.string()),
    paginationOpts: paginationOptsValidator,
    compact: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    const campus = args.campus ?? viewer?.campus;
    if (!viewer || !campus) return emptyPage;

    const flair = args.flair;
    const result = await (
      flair
        ? ctx.db
            .query('posts')
            .withIndex(
              args.sort === 'hot' ? 'by_scope_campus_flair_hot' : 'by_scope_campus_flair_created',
              (q) =>
                q
                  .eq('scope', 'general')
                  .eq('campus', campus)
                  .eq('status', 'active')
                  .eq('flair', flair)
            )
        : ctx.db
            .query('posts')
            .withIndex(
              args.sort === 'hot' ? 'by_scope_campus_hot' : 'by_scope_campus_created',
              (q) => q.eq('scope', 'general').eq('campus', campus).eq('status', 'active')
            )
    )
      .order('desc')
      .paginate(clampPage(args.paginationOpts));
    return {
      ...result,
      page: await presentPosts(ctx, result.page, viewer, { compact: args.compact }),
    };
  },
});

/**
 * Mais votados dos últimos 7 dias no campus de quem lê. A ordem vem pronta do cron
 * (`refreshTrending`); aqui só se leem os `limit` posts mostrados.
 */
export const listTopWeek = query({
  args: {
    /** Campus que a pessoa está vendo; sem ele, o de vínculo. Ler é livre, postar não. */
    campus: v.optional(campusValidator),
    flair: v.optional(v.string()),
    limit: v.optional(v.number()),
    compact: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    const campus = args.campus ?? viewer?.campus;
    if (!viewer || !campus) return [];

    const trending = await ctx.db
      .query('trendingPosts')
      .withIndex('by_campus', (q) => q.eq('campus', campus))
      .unique();
    if (!trending) return [];

    const limit = Math.max(1, Math.min(args.limit ?? TRENDING_SIZE, TRENDING_SIZE));
    // Sem filtro de flair, lê só o necessário (+ folga pequena para eventuais removidos/bloqueados).
    const slice = args.flair ? trending.postIds : trending.postIds.slice(0, limit + 8);
    const loaded = await Promise.all(slice.map((postId) => ctx.db.get(postId)));
    const posts = loaded
      .filter(
        (post): post is Doc<'posts'> =>
          post?.status === 'active' && (!args.flair || post.flair === args.flair)
      )
      .slice(0, limit);
    return presentPosts(ctx, posts, viewer, { compact: args.compact });
  },
});

/**
 * Versão paginada do "em alta na semana", lendo em lotes sobre `trendingPosts.postIds`
 * para não carregar 50 posts completos de uma vez.
 */
export const listTopWeekPaginated = query({
  args: {
    /** Campus que a pessoa está vendo; sem ele, o de vínculo. Ler é livre, postar não. */
    campus: v.optional(campusValidator),
    flair: v.optional(v.string()),
    paginationOpts: paginationOptsValidator,
    compact: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    const campus = args.campus ?? viewer?.campus;
    if (!viewer || !campus) return emptyPage;

    const trending = await ctx.db
      .query('trendingPosts')
      .withIndex('by_campus', (q) => q.eq('campus', campus))
      .unique();
    if (!trending || trending.postIds.length === 0) return emptyPage;

    const { numItems } = clampPage(args.paginationOpts);
    const rawOffset = args.paginationOpts.cursor
      ? Number.parseInt(args.paginationOpts.cursor, 10)
      : 0;
    let cursorIndex = Number.isFinite(rawOffset) && rawOffset > 0 ? rawOffset : 0;

    const matched: Doc<'posts'>[] = [];
    const batchSize = args.flair ? Math.min(TRENDING_SIZE, Math.max(numItems * 2, 20)) : numItems;

    while (cursorIndex < trending.postIds.length && matched.length < numItems) {
      const slice = trending.postIds.slice(cursorIndex, cursorIndex + batchSize);
      const docs = await Promise.all(slice.map((id) => ctx.db.get(id)));
      for (const doc of docs) {
        cursorIndex += 1;
        if (doc?.status === 'active' && (!args.flair || doc.flair === args.flair)) {
          matched.push(doc);
          if (matched.length >= numItems) break;
        }
      }
    }

    const isDone = cursorIndex >= trending.postIds.length;
    return {
      page: await presentPosts(ctx, matched, viewer, { compact: args.compact ?? true }),
      isDone,
      continueCursor: isDone ? '' : String(cursorIndex),
    };
  },
});

/**
 * Sala da matéria: só o semestre da matrícula de quem lê. Cada semestre é uma sala
 * nova; o conteúdo dos anteriores é apagado por `semesterCleanup`.
 */
export const listSubject = query({
  args: {
    subjectCode: v.string(),
    sort: sortValidator,
    onlyMyClass: v.optional(v.boolean()),
    flair: v.optional(v.string()),
    paginationOpts: paginationOptsValidator,
    compact: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    const code = args.subjectCode.trim().toUpperCase();
    const enrollment = viewer ? await getEnrollment(ctx, viewer._id, code) : null;
    if (!viewer || !enrollment) return emptyPage;

    const hot = args.sort === 'hot';
    const flair = args.flair;
    const result = await (
      args.onlyMyClass
        ? flair
          ? ctx.db
              .query('posts')
              .withIndex(
                hot
                  ? 'by_subject_semester_group_flair_hot'
                  : 'by_subject_semester_group_flair_created',
                (q) =>
                  q
                    .eq('scope', 'subject')
                    .eq('subjectCode', code)
                    .eq('semester', enrollment.semester)
                    .eq('classGroup', enrollment.classGroup)
                    .eq('status', 'active')
                    .eq('flair', flair)
              )
          : ctx.db
              .query('posts')
              .withIndex(
                hot ? 'by_subject_semester_group_hot' : 'by_subject_semester_group_created',
                (q) =>
                  q
                    .eq('scope', 'subject')
                    .eq('subjectCode', code)
                    .eq('semester', enrollment.semester)
                    .eq('classGroup', enrollment.classGroup)
                    .eq('status', 'active')
              )
        : flair
          ? ctx.db
              .query('posts')
              .withIndex(
                hot ? 'by_subject_semester_flair_hot' : 'by_subject_semester_flair_created',
                (q) =>
                  q
                    .eq('scope', 'subject')
                    .eq('subjectCode', code)
                    .eq('semester', enrollment.semester)
                    .eq('status', 'active')
                    .eq('flair', flair)
              )
          : ctx.db
              .query('posts')
              .withIndex(hot ? 'by_subject_semester_hot' : 'by_subject_semester_created', (q) =>
                q
                  .eq('scope', 'subject')
                  .eq('subjectCode', code)
                  .eq('semester', enrollment.semester)
                  .eq('status', 'active')
              )
    )
      .order('desc')
      .paginate(clampPage(args.paginationOpts));
    return {
      ...result,
      page: await presentPosts(ctx, result.page, viewer, { compact: args.compact }),
    };
  },
});

/** Salas que entram no feed "Minhas turmas" (cada uma lê uma página do índice). */
const MY_SUBJECTS_MAX = 20;

/** Cursor do feed combinado: valor de ordenação e `_creationTime` do último post da página. */
function parseMergedCursor(cursor: string | null) {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(cursor) as { v?: unknown; t?: unknown };
    return typeof parsed.v === 'number' && typeof parsed.t === 'number'
      ? { v: parsed.v, t: parsed.t }
      : null;
  } catch {
    return null;
  }
}

/**
 * Feed "Minhas turmas": posts das salas de todas as matérias que a pessoa cursa, juntos.
 * O app manda os códigos que mostra; vale só o que tem matrícula no servidor (e, como em
 * `listSubject`, o semestre dela). Cada sala lê uma página do próprio índice a partir do
 * cursor e o resultado é intercalado aqui, então o custo cresce com o número de salas,
 * não com o de posts.
 */
export const listMySubjects = query({
  args: {
    subjectCodes: v.array(v.string()),
    sort: sortValidator,
    flair: v.optional(v.string()),
    paginationOpts: paginationOptsValidator,
    compact: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return emptyPage;

    const codes = [
      ...new Set(args.subjectCodes.map((code) => code.trim().toUpperCase()).filter(Boolean)),
    ].slice(0, MY_SUBJECTS_MAX);
    const enrollments = await Promise.all(
      codes.map((code) => getEnrollment(ctx, viewer._id, code))
    );
    const rooms = enrollments.filter((row): row is Doc<'enrollments'> => row !== null);
    if (rooms.length === 0) return emptyPage;

    const { numItems } = clampPage(args.paginationOpts);
    const cursor = parseMergedCursor(args.paginationOpts.cursor);
    const hot = args.sort === 'hot';
    const sortValue = (post: Doc<'posts'>) => (hot ? post.hotScore : post.createdAt);
    const flair = args.flair;
    // Folga para empates exatos no valor do cursor, descartados abaixo.
    const perRoom = numItems + 3;

    const batches = await Promise.all(
      rooms.map((room) => {
        const posts = ctx.db.query('posts');
        const ranged = flair
          ? hot
            ? posts.withIndex('by_subject_semester_flair_hot', (q) => {
                const base = q
                  .eq('scope', 'subject')
                  .eq('subjectCode', room.subjectCode)
                  .eq('semester', room.semester)
                  .eq('status', 'active')
                  .eq('flair', flair);
                return cursor ? base.lte('hotScore', cursor.v) : base;
              })
            : posts.withIndex('by_subject_semester_flair_created', (q) => {
                const base = q
                  .eq('scope', 'subject')
                  .eq('subjectCode', room.subjectCode)
                  .eq('semester', room.semester)
                  .eq('status', 'active')
                  .eq('flair', flair);
                return cursor ? base.lte('createdAt', cursor.v) : base;
              })
          : hot
            ? posts.withIndex('by_subject_semester_hot', (q) => {
                const base = q
                  .eq('scope', 'subject')
                  .eq('subjectCode', room.subjectCode)
                  .eq('semester', room.semester)
                  .eq('status', 'active');
                return cursor ? base.lte('hotScore', cursor.v) : base;
              })
            : posts.withIndex('by_subject_semester_created', (q) => {
                const base = q
                  .eq('scope', 'subject')
                  .eq('subjectCode', room.subjectCode)
                  .eq('semester', room.semester)
                  .eq('status', 'active');
                return cursor ? base.lte('createdAt', cursor.v) : base;
              });
        return ranged.order('desc').take(perRoom);
      })
    );

    const merged = batches
      .flat()
      .filter((post) => {
        if (!cursor) return true;
        const value = sortValue(post);
        return value < cursor.v || (value === cursor.v && post._creationTime < cursor.t);
      })
      .sort((a, b) => sortValue(b) - sortValue(a) || b._creationTime - a._creationTime);

    const page = merged.slice(0, numItems);
    const last = page.at(-1);
    const isDone =
      !last || (merged.length <= numItems && batches.every((batch) => batch.length < perRoom));
    return {
      page: await presentPosts(ctx, page, viewer, { compact: args.compact ?? true }),
      isDone,
      continueCursor:
        isDone || !last ? '' : JSON.stringify({ v: sortValue(last), t: last._creationTime }),
    };
  },
});

/** Prévia enxuta dos últimos posts da sala (usada no detalhe da disciplina). */
export const listSubjectPreview = query({
  args: { subjectCode: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    const code = args.subjectCode.trim().toUpperCase();
    const enrollment = viewer ? await getEnrollment(ctx, viewer._id, code) : null;
    if (!viewer || !enrollment) return [];

    const limit = Math.max(1, Math.min(args.limit ?? 3, 10));
    const rows = await ctx.db
      .query('posts')
      .withIndex('by_subject_semester_created', (q) =>
        q
          .eq('scope', 'subject')
          .eq('subjectCode', code)
          .eq('semester', enrollment.semester)
          .eq('status', 'active')
      )
      .order('desc')
      .take(limit + 5);
    const presented = await presentPosts(ctx, rows, viewer, { compact: true });
    return presented.slice(0, limit);
  },
});

export const search = query({
  args: {
    /** Campus que a pessoa está vendo; sem ele, o de vínculo. Ler é livre, postar não. */
    campus: v.optional(campusValidator),
    text: v.string(),
    compact: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    const campus = args.campus ?? viewer?.campus;
    const text = args.text.trim().slice(0, 100);
    if (!viewer || !campus || text.length < 2) return [];
    const results = await ctx.db
      .query('posts')
      .withSearchIndex('search_posts', (q) =>
        q.search('title', text).eq('scope', 'general').eq('status', 'active').eq('campus', campus)
      )
      .take(30);
    return presentPosts(ctx, results, viewer, { compact: args.compact });
  },
});

/** Busca paginada no fórum geral do campus (full-text pelo título). */
export const searchPaginated = query({
  args: {
    /** Campus que a pessoa está vendo; sem ele, o de vínculo. Ler é livre, postar não. */
    campus: v.optional(campusValidator),
    text: v.string(),
    paginationOpts: paginationOptsValidator,
    compact: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    const campus = args.campus ?? viewer?.campus;
    const text = args.text.trim().slice(0, 100);
    if (!viewer || !campus || text.length < 2) return emptyPage;
    const result = await ctx.db
      .query('posts')
      .withSearchIndex('search_posts', (q) =>
        q.search('title', text).eq('scope', 'general').eq('status', 'active').eq('campus', campus)
      )
      .paginate(clampPage(args.paginationOpts));
    return {
      ...result,
      page: await presentPosts(ctx, result.page, viewer, { compact: args.compact ?? true }),
    };
  },
});

/** Post completo; `null` se não existir ou se quem lê não tiver acesso a ele. */
export const get = query({
  // String, não v.id: um link quebrado (deep link, push antigo) vira "indisponível" em vez de erro.
  args: { postId: v.string() },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return null;
    const postId = ctx.db.normalizeId('posts', args.postId);
    const post = postId ? await ctx.db.get(postId) : null;
    if (!post || !(await canAccessPost(ctx, viewer, post))) return null;
    const [presented] = await presentPosts(ctx, [post], viewer, { preview: false });
    return presented ?? null;
  },
});

export const listSaved = query({
  args: {
    paginationOpts: paginationOptsValidator,
    compact: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireCurrentUser(ctx);
    const result = await ctx.db
      .query('savedPosts')
      .withIndex('by_user_saved', (q) => q.eq('userId', viewer._id))
      .order('desc')
      .paginate(clampPage(args.paginationOpts));
    const loaded = await Promise.all(
      result.page.map(async (row) => {
        // Quem saiu da matéria deixa de ver o post, mesmo salvo.
        const post = await ctx.db.get(row.postId);
        return post && (await canAccessPost(ctx, viewer, post)) ? post : null;
      })
    );
    const posts = loaded.filter((post): post is Doc<'posts'> => post !== null);
    return {
      ...result,
      page: await presentPosts(ctx, posts, viewer, { compact: args.compact }),
    };
  },
});

// ------------------------------------------------------------------ criação

const createArgs = {
  scope: v.union(v.literal('general'), v.literal('subject')),
  subjectCode: v.optional(v.string()),
  /** Normalmente vazio: o Jev escolhe a categoria junto com a moderação. */
  flair: v.optional(v.string()),
  title: v.string(),
  body: v.string(),
  /** Versões do app anteriores aos anexos (uma imagem só). */
  imageStorageId: v.optional(v.id('_storage')),
  images: v.optional(v.array(v.id('_storage'))),
  /** Miniatura da primeira imagem, para a lista. */
  thumb: v.optional(v.id('_storage')),
  /** Documentos: só na sala da matéria. */
  files: v.optional(v.array(v.object({ storageId: v.id('_storage'), name: v.string() }))),
};

/**
 * Valida tudo que não depende da moderação, gasta as fichas de rate limit (antes da
 * chamada paga à IA, inclusive quando ela reprovar) e reserva os anexos. É mutation para
 * que chamadas em paralelo não furem o limite. Se algo falhar aqui, a transação inteira
 * volta e os arquivos ficam órfãos (o cron `uploads.purgeOrphans` apaga).
 */
export const beginCreate = internalMutation({
  args: {
    ...createArgs,
    /** Já canônico: a action leu e conferiu o markdown antes (ver `create`). */
    body: v.string(),
    bodyText: v.string(),
    bodyLinkCount: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    assertCanPublish(user);

    const title = args.title.trim();
    if (title.length < LIMITS.titleMin || title.length > LIMITS.titleMax) fail('TITLE_LENGTH');
    const body = args.body;

    const imageIds = [
      ...(args.imageStorageId ? [args.imageStorageId] : []),
      ...(args.images ?? []),
    ];
    const files = (args.files ?? []).map((file) => ({
      storageId: file.storageId,
      name: sanitizeFileName(file.name),
    }));
    if (files.length > 0 && args.scope !== 'subject') fail('FILES_NOT_ALLOWED');
    if (
      imageIds.length > ATTACHMENT_LIMITS.imagesPerPost ||
      files.length > ATTACHMENT_LIMITS.filesPerPost
    ) {
      fail('TOO_MANY_ATTACHMENTS');
    }
    if (files.some((file) => !documentExtension(file.name))) fail('INVALID_FILE');
    if (extractLinks(title).length + args.bodyLinkCount > LINK_LIMITS.perPost)
      fail('TOO_MANY_LINKS');

    let location;
    if (args.scope === 'general') {
      if (args.flair && !(GENERAL_FLAIRS as readonly string[]).includes(args.flair))
        fail('INVALID_FLAIR');
      if (!user.campus) fail('CAMPUS_REQUIRED');
      location = { campus: user.campus! };
    } else {
      if (args.flair && !(SUBJECT_FLAIRS as readonly string[]).includes(args.flair))
        fail('INVALID_FLAIR');
      const enrollment = await getEnrollment(ctx, user._id, args.subjectCode ?? '');
      if (!enrollment) fail('NOT_ENROLLED');
      location = {
        campus: enrollment!.campus ?? user.campus ?? ('all' as const),
        subjectCode: enrollment!.subjectCode,
        semester: enrollment!.semester,
        classGroup: enrollment!.classGroup,
      };
    }

    await consumeModerationBudget(ctx, user._id, 'post');

    const attachments: NonNullable<Doc<'posts'>['attachments']> = [];
    for (const storageId of imageIds) {
      const file = await claimUpload(ctx, storageId, user._id, 'post');
      attachments.push({ storageId, kind: 'image', ...file });
    }
    if (args.thumb) {
      if (attachments.length === 0) fail('INVALID_IMAGE');
      await claimUpload(ctx, args.thumb, user._id, 'postThumb');
      attachments[0].thumbStorageId = args.thumb;
    }
    for (const { storageId, name } of files) {
      const file = await claimUpload(ctx, storageId, user._id, 'postFile');
      // O tipo declarado no upload tem que bater com a extensão do nome.
      if (DOCUMENT_TYPES[documentExtension(name)!] !== file.contentType) fail('INVALID_FILE');
      attachments.push({ storageId, kind: 'file', name, ...file });
    }
    const totalBytes = attachments.reduce((sum, a) => sum + a.size, 0);
    if (totalBytes > ATTACHMENT_LIMITS.postMaxBytes) fail('ATTACHMENTS_TOO_LARGE');
    // Teto diário de bytes por pessoa: segura quem tenta usar as salas como depósito.
    if (totalBytes > 0) await consumeRateLimit(ctx, 'attachmentBytes', user._id, totalBytes);

    return {
      authorId: user._id,
      title,
      body,
      bodyFormat: 'markdown' as const,
      bodyText: args.bodyText,
      ...location,
      attachments,
    };
  },
});

export const insert = internalMutation({
  args: {
    scope: v.union(v.literal('general'), v.literal('subject')),
    campus: v.union(campusValidator, v.literal('all')),
    subjectCode: v.optional(v.string()),
    semester: v.optional(v.number()),
    classGroup: v.optional(v.string()),
    flair: v.string(),
    authorId: v.id('users'),
    title: v.string(),
    body: v.string(),
    bodyFormat: v.literal('markdown'),
    bodyText: v.string(),
    attachments: v.array(postAttachmentValidator),
    linkPreview: v.optional(linkPreviewValidator),
  },
  handler: async (ctx, args) => {
    const author = await ctx.db.get(args.authorId);
    const discard = async () => {
      await Promise.all(
        attachmentStorageIds(args.attachments).map((storageId) => releaseUpload(ctx, storageId))
      );
    };
    if (!author || author.suspendedAt) {
      await discard();
      return fail(author?.suspendedAt ? 'ACCOUNT_SUSPENDED' : 'NOT_FOUND');
    }
    if (
      args.scope === 'subject' &&
      (!args.subjectCode ||
        args.semester === undefined ||
        !(await getEnrollment(ctx, args.authorId, args.subjectCode, args.semester)))
    ) {
      await discard();
      return fail('NOT_ENROLLED');
    }
    const now = Date.now();
    const { attachments, ...fields } = args;
    const postId = await ctx.db.insert('posts', {
      ...fields,
      ...(attachments.length > 0 ? { attachments } : {}),
      upvotesCount: 0,
      commentsCount: 0,
      hotScore: computeHotScore(0, 0, now),
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });

    // Aviso ou prova na sala: push para a turma, no máximo um a cada 6 h por sala.
    if (
      args.scope === 'subject' &&
      CLASS_PUSH_FLAIRS.includes(args.flair) &&
      (await tryConsumeRateLimit(
        ctx,
        'classPostPush',
        `${args.subjectCode}|${args.semester}|${args.classGroup ?? ''}`
      ))
    ) {
      await ctx.scheduler.runAfter(0, internal.notifications.fanOutClass, {
        postId,
        cursor: null,
      });
    }
    return postId;
  },
});

export const discardUploads = internalMutation({
  args: { storageIds: v.array(v.id('_storage')) },
  handler: async (ctx, args) => {
    await Promise.all(args.storageIds.map((storageId) => releaseUpload(ctx, storageId)));
  },
});

export const generateImageUploadUrl = mutation({
  args: {},
  handler: async (ctx) => generateUploadUrl(ctx),
});

/** A primeira reprovação de verdade vale mais que uma falha da IA. */
const firstRejection = (verdicts: ModerationResult[]) => {
  const index = verdicts.findIndex((v) => !v.allowed && v.rule !== 'unavailable');
  if (index >= 0) return { index, verdict: verdicts[index] };
  const unavailable = verdicts.findIndex((v) => !v.allowed);
  return unavailable >= 0 ? { index: null, verdict: verdicts[unavailable] } : null;
};

/**
 * Publica um post. Confere o conteúdo dos anexos e roda a moderação antes de gravar;
 * se reprovar, apaga os anexos e devolve a regra violada (e qual imagem, se for o caso)
 * para o app explicar e manter o rascunho.
 *
 * Documentos não passam pela IA: material de aula fala de política, corpo humano e
 * violência o tempo todo, e o modelo barraria apostilas legítimas. Eles ficam restritos
 * à sala da matéria (turma com matrícula verificada no CAGR), com nome moderado junto
 * do texto, tipo conferido pelos bytes e denúncia como rede de segurança.
 */
export const create = action({
  args: createArgs,
  handler: async (
    ctx,
    args
  ): Promise<
    | { ok: true; postId: Id<'posts'> }
    | { ok: false; moderation: ModerationResult; imageIndex?: number }
  > => {
    // Sem login, nada de apagar arquivo por id (o storage não guarda quem enviou).
    if (!(await ctx.auth.getUserIdentity())) throw new Error('UNAUTHENTICATED');
    // O markdown que chegou nunca é gravado: só o canônico conferido (lib/markdownParse).
    if (args.body.length > MARKDOWN_LIMITS.sourceMax) fail('BODY_LENGTH');
    let markdown: PreparedMarkdown;
    try {
      markdown = await prepareMarkdown(args.body, 'post');
    } catch {
      return fail('INVALID_BODY');
    }
    if (markdown.charCount > LIMITS.bodyMax) fail('BODY_LENGTH');

    let prepared;
    try {
      prepared = await ctx.runMutation(internal.posts.beginCreate, {
        ...args,
        body: markdown.markdown,
        bodyText: markdown.previewText,
        bodyLinkCount: markdown.links.length,
      });
    } catch (error) {
      // Só anexo recusado apaga na hora; os demais erros ficam para o cron de órfãos.
      if (!isUploadRejection(error)) throw error;
      await ctx.runMutation(internal.uploads.discardUnclaimed, {
        storageIds: [
          ...(args.imageStorageId ? [args.imageStorageId] : []),
          ...(args.images ?? []),
          ...(args.thumb ? [args.thumb] : []),
          ...(args.files ?? []).map((file) => file.storageId),
        ],
      });
      throw error;
    }
    const { attachments, ...fields } = prepared;
    const discard = async () => {
      if (attachments.length === 0) return;
      await ctx.runMutation(internal.posts.discardUploads, {
        storageIds: attachmentStorageIds(attachments),
      });
    };

    try {
      // 1. Os bytes batem com o tipo declarado? (barato, antes de pagar a IA)
      const images: { data: Uint8Array; mediaType: string }[] = [];
      let thumbImage: { data: Uint8Array; mediaType: string } | null = null;
      for (const attachment of attachments) {
        const blob = await ctx.storage.get(attachment.storageId);
        if (attachment.kind === 'image') {
          if (!blob || !(await isValidImage(blob, attachment.contentType))) fail('INVALID_IMAGE');
          images.push({
            data: new Uint8Array(await blob!.arrayBuffer()),
            mediaType: attachment.contentType,
          });
          // A miniatura é outro arquivo: passa pela mesma checagem e moderação, senão a
          // API aceitaria uma imagem limpa com miniatura proibida na lista.
          if (attachment.thumbStorageId) {
            const thumb = await ctx.storage.get(attachment.thumbStorageId);
            if (!thumb || !(await isValidImage(thumb, 'image/jpeg'))) fail('INVALID_IMAGE');
            thumbImage = {
              data: new Uint8Array(await thumb!.arrayBuffer()),
              mediaType: 'image/jpeg',
            };
          }
        } else if (
          !blob ||
          !(await isValidDocument(blob, attachment.name ?? '', attachment.contentType))
        ) {
          fail('INVALID_FILE');
        }
      }

      // 2. Links: regras de golpe, Safe Browsing e prévia do primeiro (sem IA).
      // Links com texto entram pelo destino: a checagem vê para onde o toque leva.
      // Prévia só de link fora de spoiler (ela aparece aberta embaixo do post).
      const bodyLinks = [
        ...markdown.links.filter((link) => !link.inSpoiler),
        ...markdown.links.filter((link) => link.inSpoiler),
      ];
      const titleLinks = extractLinks(prepared.title);
      const urls = [...titleLinks, ...bodyLinks.map((link) => link.href)];
      const links = await inspectLinks(urls, {
        // A prévia é do primeiro endereço; se ele está num spoiler, nada de prévia.
        withPreview: titleLinks.length > 0 || !bodyLinks[0]?.inSpoiler,
      });
      if (links.verdict) {
        await discard();
        return { ok: false, moderation: { allowed: false, rule: links.verdict } };
      }
      const preview = links.preview;

      // 3. Moderação: texto com nomes dos arquivos e a prévia do link, e cada imagem.
      const fileNames = attachments.flatMap((a) => (a.kind === 'file' ? [a.name] : []));
      const fullText = [
        prepared.title,
        // Spoiler à mostra e destino de cada link: nada escondido da moderação.
        markdown.moderationText,
        fileNames.length > 0 ? `Arquivos anexados: ${fileNames.join(', ')}` : '',
        preview
          ? `Página do link (${preview.domain}): ${preview.title}${preview.description ? ` — ${preview.description}` : ''}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');
      const [text, ...imageVerdicts] = await Promise.all([
        moderateText(fullText, args.scope),
        ...[...images, ...(thumbImage ? [thumbImage] : [])].map((image) => moderateImage(image)),
      ]);

      const rejection = firstRejection([text, ...imageVerdicts]);
      if (rejection) {
        await discard();
        const { verdict, index } = rejection;
        return {
          ok: false,
          moderation: verdict.allowed ? verdict : { allowed: false, rule: verdict.rule },
          // índice 0 é o texto; daí em diante, as imagens na ordem enviada e, por
          // último, a miniatura (que é da primeira imagem)
          ...(index ? { imageIndex: index - 1 < images.length ? index - 1 : 0 } : {}),
        };
      }

      const postId = await ctx.runMutation(internal.posts.insert, {
        ...fields,
        attachments,
        scope: args.scope,
        flair: args.flair ?? text.flair ?? 'geral',
        linkPreview: preview ?? undefined,
      });
      return { ok: true, postId };
    } catch (error) {
      await discard();
      throw error;
    }
  },
});

// ------------------------------------------------------------------- edição

/** Correção logo depois de publicar não marca "editado" nem guarda versão. */
const EDIT_GRACE_MS = 5 * 60 * 1000;
/** Versões guardadas por post (cada edição passa pela moderação, que custa). */
const MAX_REVISIONS = 20;

const editArgs = {
  postId: v.id('posts'),
  title: v.string(),
  body: v.string(),
  /** Versão que o app abriu para editar: se mudou no meio, não sobrescreve. */
  expectedRevision: v.number(),
};

async function requireEditablePost(
  ctx: QueryCtx,
  user: Doc<'users'>,
  postId: Id<'posts'>,
  expectedRevision: number
) {
  const post = await ctx.db.get(postId);
  if (!post || post.authorId !== user._id) return fail('FORBIDDEN');
  // Oculto por denúncia não edita: a edição apagaria o que foi denunciado.
  if (post.status !== 'active') fail('NOT_EDITABLE');
  // Saiu da matéria (ou o semestre acabou): não edita mais, mas continua podendo apagar.
  if (!(await canAccessPost(ctx, user, post))) fail('NOT_EDITABLE');
  if ((post.revision ?? 1) !== expectedRevision) fail('EDIT_CONFLICT');
  return post;
}

/**
 * Valida a edição e gasta as fichas antes da moderação (chamada paga), como `beginCreate`.
 * `unchanged`: nada mudou, não gasta nem chama a IA.
 */
export const beginEdit = internalMutation({
  args: { ...editArgs, bodyText: v.string(), bodyLinkCount: v.number() },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    assertCanPublish(user);
    const post = await requireEditablePost(ctx, user, args.postId, args.expectedRevision);

    const title = args.title.trim();
    if (title.length < LIMITS.titleMin || title.length > LIMITS.titleMax) fail('TITLE_LENGTH');
    if (extractLinks(title).length + args.bodyLinkCount > LINK_LIMITS.perPost)
      fail('TOO_MANY_LINKS');
    if (title === post.title && args.body === post.body) return { unchanged: true as const };

    const revisions = await ctx.db
      .query('postRevisions')
      .withIndex('by_post_created', (q) => q.eq('postId', post._id))
      .take(MAX_REVISIONS);
    if (revisions.length >= MAX_REVISIONS) fail('EDIT_LIMIT');

    await consumeModerationBudget(ctx, user._id, 'postEdit');
    const fileNames = (post.attachments ?? []).flatMap((a) => (a.kind === 'file' ? [a.name!] : []));
    return { unchanged: false as const, title, scope: post.scope, fileNames };
  },
});

/** Grava a edição já aprovada. Confere de novo a versão: outra edição pode ter passado. */
export const applyEdit = internalMutation({
  args: {
    ...editArgs,
    bodyText: v.string(),
    linkPreview: v.optional(linkPreviewValidator),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const post = await requireEditablePost(ctx, user, args.postId, args.expectedRevision);
    const now = Date.now();
    const revision = (post.revision ?? 1) + 1;
    // Correção em silêncio só logo depois de publicar e enquanto ninguém reagiu: com
    // denúncia, comentário ou voto, toda mudança fica no histórico (a versão denunciada
    // ou respondida não pode sumir).
    const reported = await ctx.db
      .query('reports')
      .withIndex('by_target', (q) => q.eq('targetType', 'post').eq('targetId', post._id))
      .first();
    const silent =
      !post.editedAt &&
      now - post.createdAt < EDIT_GRACE_MS &&
      !reported &&
      post.commentsCount === 0 &&
      post.upvotesCount === 0;
    if (!silent) {
      await ctx.db.insert('postRevisions', {
        postId: post._id,
        revision: post.revision ?? 1,
        title: post.title,
        body: post.body,
        ...(post.bodyFormat ? { bodyFormat: post.bodyFormat } : {}),
        createdAt: post.editedAt ?? post.createdAt,
        replacedAt: now,
      });
    }
    await ctx.db.patch(post._id, {
      title: args.title.trim(),
      body: args.body,
      bodyFormat: 'markdown',
      bodyText: args.bodyText,
      linkPreview: args.linkPreview,
      revision,
      ...(silent ? {} : { editedAt: now }),
      updatedAt: now,
    });
    return { revision, silent };
  },
});

/**
 * Edita título e texto de um post próprio (anexos não mudam). Passa pelo mesmo caminho
 * da publicação: markdown canônico, checagem de links e moderação. Se reprovar, a versão
 * no ar continua e o app mostra o motivo. A versão anterior vai para o histórico.
 */
export const edit = action({
  args: editArgs,
  handler: async (
    ctx,
    args
  ): Promise<
    | { ok: true; revision: number; silent: boolean; unchanged: boolean }
    | { ok: false; moderation: ModerationResult }
  > => {
    if (!(await ctx.auth.getUserIdentity())) throw new Error('UNAUTHENTICATED');
    if (args.body.length > MARKDOWN_LIMITS.sourceMax) fail('BODY_LENGTH');
    let markdown: PreparedMarkdown;
    try {
      markdown = await prepareMarkdown(args.body, 'post');
    } catch {
      return fail('INVALID_BODY');
    }
    if (markdown.charCount > LIMITS.bodyMax) fail('BODY_LENGTH');

    const begin = await ctx.runMutation(internal.posts.beginEdit, {
      ...args,
      body: markdown.markdown,
      bodyText: markdown.previewText,
      bodyLinkCount: markdown.links.length,
    });
    if (begin.unchanged) {
      return { ok: true, revision: args.expectedRevision, silent: true, unchanged: true };
    }

    const bodyLinks = [
      ...markdown.links.filter((link) => !link.inSpoiler),
      ...markdown.links.filter((link) => link.inSpoiler),
    ];
    const titleLinks = extractLinks(begin.title);
    const links = await inspectLinks([...titleLinks, ...bodyLinks.map((link) => link.href)], {
      withPreview: titleLinks.length > 0 || !bodyLinks[0]?.inSpoiler,
    });
    if (links.verdict) return { ok: false, moderation: { allowed: false, rule: links.verdict } };
    const preview = links.preview;

    const fullText = [
      begin.title,
      markdown.moderationText,
      begin.fileNames.length > 0 ? `Arquivos anexados: ${begin.fileNames.join(', ')}` : '',
      preview
        ? `Página do link (${preview.domain}): ${preview.title}${preview.description ? ` — ${preview.description}` : ''}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    // Sem `scope`: a categoria do post não muda na edição (não pergunta à IA à toa).
    const verdict = await moderateText(fullText);
    if (!verdict.allowed) return { ok: false, moderation: { allowed: false, rule: verdict.rule } };

    const { revision, silent } = await ctx.runMutation(internal.posts.applyEdit, {
      ...args,
      title: begin.title,
      body: markdown.markdown,
      bodyText: markdown.previewText,
      linkPreview: preview ?? undefined,
    });
    return { ok: true, revision, silent, unchanged: false };
  },
});

/** Histórico de edição: versões anteriores, da mais nova para a mais antiga. */
export const listRevisions = query({
  args: { postId: v.string() },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (!viewer) return null;
    const postId = ctx.db.normalizeId('posts', args.postId);
    const post = postId ? await ctx.db.get(postId) : null;
    if (!post || post.status !== 'active' || !(await canAccessPost(ctx, viewer, post))) return null;
    // Bloqueio vale para o histórico também (nos dois sentidos, como no resto do fórum).
    if (await isBlockedEitherWay(ctx, viewer._id, post.authorId)) return null;
    const revisions = await ctx.db
      .query('postRevisions')
      .withIndex('by_post_created', (q) => q.eq('postId', post._id))
      .order('desc')
      .take(MAX_REVISIONS);
    return {
      current: {
        title: post.title,
        body: post.body,
        bodyFormat: post.bodyFormat ?? ('plain' as const),
        since: post.editedAt ?? post.createdAt,
      },
      previous: revisions.map((revision) => ({
        _id: revision._id,
        title: revision.title,
        body: revision.body,
        bodyFormat: revision.bodyFormat ?? ('plain' as const),
        since: revision.createdAt,
        replacedAt: revision.replacedAt,
      })),
    };
  },
});

/** Apaga o histórico de edição de um post (são no máximo `MAX_REVISIONS` linhas). */
export async function deletePostRevisions(ctx: MutationCtx, postId: Id<'posts'>) {
  const revisions = await ctx.db
    .query('postRevisions')
    .withIndex('by_post_created', (q) => q.eq('postId', postId))
    .take(MAX_REVISIONS + 10);
  await Promise.all(revisions.map((revision) => ctx.db.delete(revision._id)));
  return revisions.length;
}

// ---------------------------------------------------------------- interação

export const toggleVote = mutation({
  args: { postId: v.id('posts') },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    await consumeRateLimit(ctx, 'vote', user._id);
    const post = await requirePostAccess(ctx, user, args.postId);
    if (await isBlockedEitherWay(ctx, user._id, post.authorId)) return fail('NOT_FOUND');

    const existing = await ctx.db
      .query('votes')
      .withIndex('by_user_target', (q) =>
        q.eq('userId', user._id).eq('targetType', 'post').eq('targetId', args.postId)
      )
      .unique();

    const upvotesCount = Math.max(0, post.upvotesCount + (existing ? -1 : 1));
    if (existing) {
      await ctx.db.delete(existing._id);
    } else {
      await ctx.db.insert('votes', {
        userId: user._id,
        targetType: 'post',
        targetId: args.postId,
        value: 1,
        createdAt: Date.now(),
      });
    }
    const milestone = existing
      ? null
      : reachedMilestone(POST_MILESTONES, upvotesCount, post.lastNotifiedMilestone);
    await ctx.db.patch(args.postId, {
      upvotesCount,
      hotScore: computeHotScore(upvotesCount, post.commentsCount, post.createdAt),
      ...(milestone ? { lastNotifiedMilestone: milestone } : {}),
    });
    if (milestone) {
      await notify(ctx, {
        recipientId: post.authorId,
        kind: 'post_milestone',
        targetKey: `${args.postId}:${milestone}`,
        postId: args.postId,
        milestone,
      });
    }
    return { voted: !existing, upvotesCount };
  },
});

export const toggleSave = mutation({
  args: { postId: v.id('posts') },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    await consumeRateLimit(ctx, 'save', user._id);
    const existing = await ctx.db
      .query('savedPosts')
      .withIndex('by_user_post', (q) => q.eq('userId', user._id).eq('postId', args.postId))
      .unique();
    if (existing) {
      await ctx.db.delete(existing._id);
      return { saved: false };
    }
    const post = await requirePostAccess(ctx, user, args.postId, 'read');
    if (await isBlockedEitherWay(ctx, user._id, post.authorId)) return fail('NOT_FOUND');
    await ctx.db.insert('savedPosts', {
      userId: user._id,
      postId: args.postId,
      savedAt: Date.now(),
    });
    return { saved: true };
  },
});

export const remove = mutation({
  args: { postId: v.id('posts') },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const post = await ctx.db.get(args.postId);
    if (!post || post.authorId !== user._id) fail('FORBIDDEN');
    // Quem apaga o post leva os arquivos, o texto e o histórico de edição junto.
    await Promise.all(postStorageIds(post!).map((storageId) => releaseUpload(ctx, storageId)));
    await deletePostRevisions(ctx, args.postId);
    await ctx.db.patch(args.postId, {
      status: 'deleted',
      title: '',
      body: '',
      bodyText: undefined,
      linkPreview: undefined,
      imageStorageId: undefined,
      attachments: undefined,
      updatedAt: Date.now(),
    });
  },
});

// ------------------------------------------------------------- em alta (cron)

const TRENDING_SIZE = 50;
const TRENDING_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
/**
 * Candidatos lidos por campus, pelo índice "em alta". O hotScore pesa votos em log e
 * tempo linear, então os mais votados da semana estão entre os primeiros.
 */
const TRENDING_CANDIDATES = 200;
const CAMPUSES = ['florianopolis', 'joinville', 'ararangua', 'blumenau', 'curitibanos'] as const;

/** Recalcula o "em alta na semana" de cada campus. Só grava se a ordem mudou. */
export const refreshTrending = internalMutation({
  args: {},
  handler: async (ctx) => {
    const since = Date.now() - TRENDING_WINDOW_MS;
    for (const campus of CAMPUSES) {
      const candidates = await ctx.db
        .query('posts')
        .withIndex('by_scope_campus_hot', (q) =>
          q.eq('scope', 'general').eq('campus', campus).eq('status', 'active')
        )
        .order('desc')
        .take(TRENDING_CANDIDATES);
      const postIds = candidates
        .filter((post) => post.createdAt >= since)
        .sort((a, b) => b.upvotesCount - a.upvotesCount || b.createdAt - a.createdAt)
        .slice(0, TRENDING_SIZE)
        .map((post) => post._id);

      const existing = await ctx.db
        .query('trendingPosts')
        .withIndex('by_campus', (q) => q.eq('campus', campus))
        .unique();
      if (!existing) {
        await ctx.db.insert('trendingPosts', { campus, postIds, updatedAt: Date.now() });
      } else if (existing.postIds.join() !== postIds.join()) {
        await ctx.db.patch(existing._id, { postIds, updatedAt: Date.now() });
      }
    }
  },
});

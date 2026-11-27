import { v, type Infer } from 'convex/values';
import { internalMutation, type MutationCtx } from './_generated/server';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { canAccessPost, getEnrollment } from './lib/community';
import {
  classDeadlineMessage,
  classPostMessage,
  commentReplyMessage,
  contentHiddenMessage,
  milestoneMessage,
  postCommentMessage,
} from './lib/pushMessages';
import { tryConsumeRateLimit } from './lib/rateLimit';
import { sendPushToUser, type PushMessage } from './push';
import { notificationKindValidator } from './validators';

/**
 * Pushes da comunidade. As mutations chamam `notify` com o que aconteceu; ele grava (ou
 * agrupa) uma linha em `notifications` e agenda o envio para daqui a 1 min (`flush`). No envio
 * tudo é conferido de novo (conteúdo ainda ativo, acesso, bloqueios, preferências, limite por
 * pessoa, horário silencioso) e o texto é montado no idioma de cada aparelho.
 */

export type NotificationKind = Infer<typeof notificationKindValidator>;
type Category = 'replies' | 'votes' | 'classroom';

/** Categoria que a pessoa pode desligar nos Ajustes (`null` = sempre ligado). */
const CATEGORY: Record<NotificationKind, Category | null> = {
  post_comment: 'replies',
  comment_reply: 'replies',
  post_milestone: 'votes',
  comment_milestone: 'votes',
  class_post: 'classroom',
  class_deadline: 'classroom',
  content_hidden: null,
};

/** Canal Android de cada tipo (precisa existir em `features/notifications/channels.ts`). */
const CHANNEL: Record<NotificationKind, string> = {
  post_comment: 'replies',
  comment_reply: 'replies',
  post_milestone: 'votes',
  comment_milestone: 'votes',
  class_post: 'classroom',
  class_deadline: 'classroom',
  content_hidden: 'default',
};

/** Janela de agrupamento: atividades nesse intervalo viram um push só. */
const SEND_DELAY_MS = 60 * 1000;
const MAX_ACTORS = 5;
/** Atividade antiga sai do banco (cron diário). */
const RETENTION_MS = 60 * 24 * 60 * 60 * 1000;

export const POST_MILESTONES = [5, 10, 25, 50, 100];
export const COMMENT_MILESTONES = [10, 25, 50];

/** Maior marco atingido e ainda não avisado, ou `null`. */
export function reachedMilestone(milestones: number[], count: number, last: number | undefined) {
  const reached = milestones.filter((m) => m <= count && m > (last ?? 0));
  return reached.length > 0 ? reached[reached.length - 1] : null;
}

function categoryEnabled(user: Doc<'users'>, kind: NotificationKind) {
  const category = CATEGORY[kind];
  return !category || user.pushPrefs?.[category] !== false;
}

async function isBlockedEitherWay(ctx: MutationCtx, a: Id<'users'>, b: Id<'users'>) {
  const pair = (blocker: Id<'users'>, blocked: Id<'users'>) =>
    ctx.db
      .query('blocks')
      .withIndex('by_pair', (q) => q.eq('blockerId', blocker).eq('blockedUserId', blocked))
      .first();
  return !!((await pair(a, b)) || (await pair(b, a)));
}

/** Horário silencioso (23h–8h em Brasília, UTC−3): devolve quando enviar, ou `null` se já pode. */
function quietHoursEnd(now: number) {
  const hourBrt = (new Date(now).getUTCHours() + 21) % 24;
  if (hourBrt >= 8 && hourBrt < 23) return null;
  const end = new Date(now);
  end.setUTCHours(11, 0, 0, 0); // 8h em Brasília
  if (end.getTime() <= now) end.setUTCDate(end.getUTCDate() + 1);
  return end.getTime();
}

export interface NotifyInput {
  recipientId: Id<'users'>;
  kind: NotificationKind;
  targetKey: string;
  /** Quem agiu. Ausente nos avisos anônimos (votos, denúncias). */
  actorId?: Id<'users'>;
  postId?: Id<'posts'>;
  commentId?: Id<'comments'>;
  deadlineId?: Id<'sharedDeadlines'>;
  milestone?: number;
}

/**
 * Registra uma atividade para `recipientId`. Nunca lança: é efeito colateral de quem chama.
 * Ignora a própria ação, contas suspensas ou demo, bloqueios e categoria desligada.
 */
export async function notify(ctx: MutationCtx, input: NotifyInput) {
  if (input.actorId && input.actorId === input.recipientId) return;
  const recipient = await ctx.db.get(input.recipientId);
  if (!recipient || recipient.suspendedAt || recipient.isReviewerDemo) return;
  if (!categoryEnabled(recipient, input.kind)) return;
  if (input.actorId) {
    const actor = await ctx.db.get(input.actorId);
    if (!actor || actor.isReviewerDemo) return;
    if (await isBlockedEitherWay(ctx, recipient._id, actor._id)) return;
  }

  const now = Date.now();
  const pending = await ctx.db
    .query('notifications')
    .withIndex('by_recipient_target', (q) =>
      q.eq('recipientId', input.recipientId).eq('kind', input.kind).eq('targetKey', input.targetKey)
    )
    .order('desc')
    .first();

  if (pending?.pendingUntil) {
    const known = input.actorId ? pending.actorIds.includes(input.actorId) : true;
    await ctx.db.patch(pending._id, {
      actorIds: input.actorId
        ? [input.actorId, ...pending.actorIds.filter((id) => id !== input.actorId)].slice(
            0,
            MAX_ACTORS
          )
        : pending.actorIds,
      actorCount: pending.actorCount + (known ? 0 : 1),
      ...(input.commentId ? { commentId: input.commentId } : {}),
      updatedAt: now,
    });
    return;
  }

  const notificationId = await ctx.db.insert('notifications', {
    recipientId: input.recipientId,
    kind: input.kind,
    targetKey: input.targetKey,
    postId: input.postId,
    commentId: input.commentId,
    deadlineId: input.deadlineId,
    actorIds: input.actorId ? [input.actorId] : [],
    actorCount: input.actorId ? 1 : 0,
    milestone: input.milestone,
    pendingUntil: now + SEND_DELAY_MS,
    createdAt: now,
    updatedAt: now,
  });
  await ctx.scheduler.runAfter(SEND_DELAY_MS, internal.notifications.flush, { notificationId });
}

/** Envia o push de uma linha. Depois disso a linha fica só como histórico. */
export const flush = internalMutation({
  args: { notificationId: v.id('notifications') },
  handler: async (ctx, { notificationId }) => {
    const row = await ctx.db.get(notificationId);
    if (!row?.pendingUntil) return;

    const now = Date.now();
    const sendAt = quietHoursEnd(now);
    if (sendAt) {
      // Segue aberta para agrupar o que chegar durante a noite.
      await ctx.db.patch(row._id, { pendingUntil: sendAt });
      await ctx.scheduler.runAt(sendAt, internal.notifications.flush, { notificationId });
      return;
    }

    await ctx.db.patch(row._id, { pendingUntil: undefined, sentAt: now });
    const recipient = await ctx.db.get(row.recipientId);
    if (!recipient || recipient.suspendedAt || !categoryEnabled(recipient, row.kind)) return;

    const built = await buildMessage(ctx, row, recipient);
    if (!built) return;
    // Aviso de conteúdo ocultado não entra no limite: é sobre a conta da pessoa.
    if (
      row.kind !== 'content_hidden' &&
      !(await tryConsumeRateLimit(ctx, 'pushReceived', recipient._id))
    ) {
      return;
    }

    await sendPushToUser(ctx, recipient._id, (locale) => ({
      ...built.text(locale),
      data: built.url ? { url: built.url } : undefined,
      channelId: CHANNEL[row.kind],
    }));
  },
});

type Built = {
  text: (locale: string | undefined) => Pick<PushMessage, 'title' | 'body'>;
  url?: string;
};

/** Confere se ainda faz sentido avisar e monta o texto. `null` = não envia. */
async function buildMessage(
  ctx: MutationCtx,
  row: Doc<'notifications'>,
  recipient: Doc<'users'>
): Promise<Built | null> {
  // Quem agiu e continua visível para a pessoa (bloqueios feitos depois contam).
  const actors: Doc<'users'>[] = [];
  for (const id of row.actorIds) {
    const actor = await ctx.db.get(id);
    if (actor && !actor.suspendedAt && !(await isBlockedEitherWay(ctx, recipient._id, id))) {
      actors.push(actor);
    }
  }
  const actorCount = Math.max(1, row.actorCount - (row.actorIds.length - actors.length));

  const loadPost = async () => {
    const post = row.postId ? await ctx.db.get(row.postId) : null;
    return post && (await canAccessPost(ctx, recipient, post)) ? post : null;
  };
  const loadComment = async () => {
    const comment = row.commentId ? await ctx.db.get(row.commentId) : null;
    return comment?.status === 'active' ? comment : null;
  };

  switch (row.kind) {
    case 'post_comment':
    case 'comment_reply': {
      const [post, comment] = [await loadPost(), await loadComment()];
      if (!post || !comment || actors.length === 0) return null;
      const actorName = actors[0].displayName;
      return {
        url: `/post/${post._id}?comment=${comment._id}`,
        text: (locale) =>
          row.kind === 'post_comment'
            ? postCommentMessage(locale, {
                actorName,
                actorCount,
                postTitle: post.title,
                commentBody: comment.body,
              })
            : commentReplyMessage(locale, { actorName, actorCount, commentBody: comment.body }),
      };
    }

    case 'post_milestone': {
      const post = await loadPost();
      if (!post || !row.milestone || post.upvotesCount < row.milestone) return null;
      const milestone = row.milestone;
      return {
        url: `/post/${post._id}`,
        text: (locale) => milestoneMessage(locale, { target: 'post', milestone, text: post.title }),
      };
    }

    case 'comment_milestone': {
      const [post, comment] = [await loadPost(), await loadComment()];
      if (!post || !comment || !row.milestone || comment.upvotesCount < row.milestone) return null;
      const milestone = row.milestone;
      return {
        url: `/post/${post._id}?comment=${comment._id}`,
        text: (locale) =>
          milestoneMessage(locale, { target: 'comment', milestone, text: comment.body }),
      };
    }

    case 'class_post': {
      const post = await loadPost();
      if (!post?.subjectCode || actors.length === 0) return null;
      const subjectCode = post.subjectCode;
      return {
        url: `/post/${post._id}`,
        text: (locale) =>
          classPostMessage(locale, {
            flair: post.flair,
            subjectCode,
            classGroup: post.classGroup,
            postTitle: post.title,
          }),
      };
    }

    case 'class_deadline': {
      const deadline = row.deadlineId ? await ctx.db.get(row.deadlineId) : null;
      if (
        deadline?.status !== 'active' ||
        !(await getEnrollment(ctx, recipient._id, deadline.subjectCode, deadline.semester))
      ) {
        return null;
      }
      return {
        url: `/room/${encodeURIComponent(deadline.subjectCode)}`,
        text: (locale) =>
          classDeadlineMessage(locale, {
            type: deadline.type,
            title: deadline.title,
            subjectCode: deadline.subjectCode,
            date: deadline.date,
            confirmations: deadline.confirmationsCount,
          }),
      };
    }

    case 'content_hidden': {
      // Se a moderação restaurou antes do envio, não avisa.
      if (row.commentId) {
        const comment = await ctx.db.get(row.commentId);
        if (comment?.status !== 'hidden_by_reports') return null;
        return { text: (locale) => contentHiddenMessage(locale, { target: 'comment', text: '' }) };
      }
      if (row.deadlineId) {
        const deadline = await ctx.db.get(row.deadlineId);
        if (deadline?.status !== 'hidden_by_reports') return null;
        const text = deadline.title;
        return { text: (locale) => contentHiddenMessage(locale, { target: 'deadline', text }) };
      }
      const post = row.postId ? await ctx.db.get(row.postId) : null;
      if (post?.status !== 'hidden_by_reports') return null;
      const text = post.title;
      return { text: (locale) => contentHiddenMessage(locale, { target: 'post', text }) };
    }
  }
}

// ---------------------------------------------------------------- turma

const FAN_OUT_PAGE = 100;

/**
 * Avisa a turma (mesma matéria, semestre e turma) de um aviso/prova ou de uma data confirmada.
 * Lotes de 100 matrículas, reagendando até o fim. Quem publicou e quem já confirmou a data
 * ficam de fora.
 */
export const fanOutClass = internalMutation({
  args: {
    postId: v.optional(v.id('posts')),
    deadlineId: v.optional(v.id('sharedDeadlines')),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    let target;
    if (args.postId) {
      const post = await ctx.db.get(args.postId);
      if (post?.status !== 'active' || !post.subjectCode || post.semester === undefined) return;
      target = {
        kind: 'class_post' as const,
        id: post._id as string,
        authorId: post.authorId,
        subjectCode: post.subjectCode,
        semester: post.semester,
        classGroup: post.classGroup,
      };
    } else if (args.deadlineId) {
      const deadline = await ctx.db.get(args.deadlineId);
      if (deadline?.status !== 'active') return;
      target = {
        kind: 'class_deadline' as const,
        id: deadline._id as string,
        authorId: deadline.createdBy,
        subjectCode: deadline.subjectCode,
        semester: deadline.semester,
        classGroup: deadline.classGroup,
      };
    } else {
      return;
    }

    const { subjectCode, semester, classGroup } = target;
    const page = await (
      classGroup
        ? ctx.db
            .query('enrollments')
            .withIndex('by_subject_semester_group', (q) =>
              q.eq('subjectCode', subjectCode).eq('semester', semester).eq('classGroup', classGroup)
            )
        : ctx.db
            .query('enrollments')
            .withIndex('by_subject_semester_group', (q) =>
              q.eq('subjectCode', subjectCode).eq('semester', semester)
            )
    ).paginate({ numItems: FAN_OUT_PAGE, cursor: args.cursor });

    for (const enrollment of page.page) {
      if (enrollment.userId === target.authorId) continue;
      if (args.deadlineId) {
        const deadlineId = args.deadlineId;
        const confirmed = await ctx.db
          .query('sharedDeadlineConfirmations')
          .withIndex('by_deadline_user', (q) =>
            q.eq('deadlineId', deadlineId).eq('userId', enrollment.userId)
          )
          .first();
        if (confirmed) continue;
      }
      await notify(ctx, {
        recipientId: enrollment.userId,
        kind: target.kind,
        targetKey: target.id,
        actorId: target.authorId,
        postId: args.postId,
        deadlineId: args.deadlineId,
      });
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.notifications.fanOutClass, {
        postId: args.postId,
        deadlineId: args.deadlineId,
        cursor: page.continueCursor,
      });
    }
  },
});

// ---------------------------------------------------------------- limpeza

/** Cron diário: atividade com mais de 60 dias sai do banco. */
export const purgeOld = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db
      .query('notifications')
      .withIndex('by_updated', (q) => q.lt('updatedAt', Date.now() - RETENTION_MS))
      .take(500);
    await Promise.all(old.map((row) => ctx.db.delete(row._id)));
    if (old.length === 500) {
      await ctx.scheduler.runAfter(0, internal.notifications.purgeOld, {});
    }
  },
});

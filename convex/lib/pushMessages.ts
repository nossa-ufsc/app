import type { PushMessage } from '../push';

/**
 * Textos dos pushes da comunidade, montados no servidor no idioma do aparelho
 * (`pushDevices.locale`). Português é o padrão.
 */

type Lang = 'pt' | 'en' | 'es';

export function langOf(locale: string | undefined): Lang {
  if (locale?.startsWith('en')) return 'en';
  if (locale?.startsWith('es')) return 'es';
  return 'pt';
}

/** Corta no limite sem quebrar palavra quando dá, e tira quebras de linha. */
export function snippet(text: string, max: number) {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${space > max * 0.6 ? cut.slice(0, space) : cut}…`;
}

const others = (lang: Lang, n: number) =>
  ({
    pt: n === 1 ? 'mais 1 pessoa' : `mais ${n} pessoas`,
    en: n === 1 ? '1 other' : `${n} others`,
    es: n === 1 ? '1 persona más' : `${n} personas más`,
  })[lang];

/** "Ana" ou "Ana e mais 2 pessoas". */
function actors(lang: Lang, name: string, count: number) {
  if (count <= 1) return name;
  const and = { pt: 'e', en: 'and', es: 'y' }[lang];
  return `${name} ${and} ${others(lang, count - 1)}`;
}

export function postCommentMessage(
  locale: string | undefined,
  p: { actorName: string; actorCount: number; postTitle: string; commentBody: string }
): Pick<PushMessage, 'title' | 'body'> {
  const lang = langOf(locale);
  const who = actors(lang, p.actorName, p.actorCount);
  const title = `“${snippet(p.postTitle, 40)}”`;
  const plural = p.actorCount > 1;
  return {
    title: {
      pt: `${who} ${plural ? 'comentaram' : 'comentou'} em ${title}`,
      en: `${who} commented on ${title}`,
      es: `${who} ${plural ? 'comentaron' : 'comentó'} en ${title}`,
    }[lang],
    body: snippet(p.commentBody, 120),
  };
}

export function commentReplyMessage(
  locale: string | undefined,
  p: { actorName: string; actorCount: number; commentBody: string }
): Pick<PushMessage, 'title' | 'body'> {
  const lang = langOf(locale);
  const who = actors(lang, p.actorName, p.actorCount);
  const plural = p.actorCount > 1;
  return {
    title: {
      pt: `${who} ${plural ? 'responderam' : 'respondeu'} seu comentário`,
      en: `${who} replied to your comment`,
      es: `${who} ${plural ? 'respondieron' : 'respondió'} a tu comentario`,
    }[lang],
    body: snippet(p.commentBody, 120),
  };
}

export function milestoneMessage(
  locale: string | undefined,
  p: { target: 'post' | 'comment'; milestone: number; text: string }
): Pick<PushMessage, 'title' | 'body'> {
  const lang = langOf(locale);
  const n = p.milestone;
  const title =
    p.target === 'post'
      ? {
          pt: `Seu post chegou a ${n} votos 🎉`,
          en: `Your post reached ${n} upvotes 🎉`,
          es: `Tu post llegó a ${n} votos 🎉`,
        }
      : {
          pt: `Seu comentário chegou a ${n} votos 🎉`,
          en: `Your comment reached ${n} upvotes 🎉`,
          es: `Tu comentario llegó a ${n} votos 🎉`,
        };
  return { title: title[lang], body: snippet(p.text, 120) };
}

export function classPostMessage(
  locale: string | undefined,
  p: { flair: string; subjectCode: string; classGroup?: string; postTitle: string }
): Pick<PushMessage, 'title' | 'body'> {
  const lang = langOf(locale);
  const room = p.classGroup ? `${p.subjectCode} · ${p.classGroup}` : p.subjectCode;
  const title =
    p.flair === 'provas'
      ? { pt: `📝 Prova em ${room}`, en: `📝 Exam post in ${room}`, es: `📝 Examen en ${room}` }
      : { pt: `📌 Aviso em ${room}`, en: `📌 Notice in ${room}`, es: `📌 Aviso en ${room}` };
  return { title: title[lang], body: snippet(p.postTitle, 140) };
}

const DEADLINE_TYPES: Record<string, Record<Lang, string>> = {
  exam: { pt: 'Prova', en: 'Exam', es: 'Examen' },
  assignment: { pt: 'Trabalho', en: 'Assignment', es: 'Trabajo' },
  task: { pt: 'Entrega', en: 'Due date', es: 'Entrega' },
};

/** Data só com dia (meia-noite UTC) sai sem hora; com hora, no fuso de Brasília. */
function formatDeadlineDate(lang: Lang, iso: string) {
  const date = new Date(iso);
  const dateOnly = iso.endsWith('T00:00:00.000Z');
  const locale = { pt: 'pt-BR', en: 'en-US', es: 'es' }[lang];
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: dateOnly ? 'UTC' : 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      weekday: 'short',
      ...(dateOnly ? {} : { hour: '2-digit', minute: '2-digit' }),
    }).format(date);
  } catch {
    return iso.slice(0, 10);
  }
}

export function classDeadlineMessage(
  locale: string | undefined,
  p: { type: string; title: string; subjectCode: string; date: string; confirmations: number }
): Pick<PushMessage, 'title' | 'body'> {
  const lang = langOf(locale);
  const type = (DEADLINE_TYPES[p.type] ?? DEADLINE_TYPES.task)[lang];
  const when = formatDeadlineDate(lang, p.date);
  const n = p.confirmations;
  return {
    title: {
      pt: `📅 ${type} de ${p.subjectCode}: ${when}`,
      en: `📅 ${p.subjectCode} ${type.toLowerCase()}: ${when}`,
      es: `📅 ${type} de ${p.subjectCode}: ${when}`,
    }[lang],
    body: {
      pt: `${snippet(p.title, 60)} · confirmada por ${n} colegas. Toque para salvar na agenda.`,
      en: `${snippet(p.title, 60)} · confirmed by ${n} classmates. Tap to add it to your calendar.`,
      es: `${snippet(p.title, 60)} · confirmada por ${n} compañeros. Toca para guardarla.`,
    }[lang],
  };
}

export function contentHiddenMessage(
  locale: string | undefined,
  p: { target: 'post' | 'comment' | 'deadline'; text: string }
): Pick<PushMessage, 'title' | 'body'> {
  const lang = langOf(locale);
  const what = {
    post: { pt: 'Seu post foi ocultado', en: 'Your post was hidden', es: 'Tu post fue ocultado' },
    comment: {
      pt: 'Seu comentário foi ocultado',
      en: 'Your comment was hidden',
      es: 'Tu comentario fue ocultado',
    },
    deadline: {
      pt: 'Sua data compartilhada foi ocultada',
      en: 'Your shared date was hidden',
      es: 'Tu fecha compartida fue ocultada',
    },
  }[p.target][lang];
  const suffix = {
    pt: 'após denúncias de outros alunos',
    en: 'after reports from other students',
    es: 'tras denuncias de otros estudiantes',
  }[lang];
  const review = {
    pt: 'A moderação vai revisar; se estiver tudo certo, ele volta.',
    en: 'Moderators will review it; if it’s fine, it comes back.',
    es: 'La moderación lo revisará; si está todo bien, vuelve.',
  }[lang];
  return {
    title: `${what} ${suffix}`,
    body: p.text ? `“${snippet(p.text, 60)}”. ${review}` : review,
  };
}

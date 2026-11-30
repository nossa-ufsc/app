import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';
import { ORPHAN_DEEP_WINDOW_MS } from './uploads';

const crons = cronJobs();

// Salas de matéria duram um semestre: apaga o conteúdo de semestres encerrados.
crons.daily(
  'purge ended semesters',
  { hourUTC: 7, minuteUTC: 0 },
  internal.semesterCleanup.purgeEndedSemesters,
  {}
);

// "Em alta na semana": um documento por campus em vez de reler centenas de posts a cada voto.
crons.interval('refresh trending posts', { minutes: 10 }, internal.posts.refreshTrending, {});

// Arquivos enviados e nunca anexados (post desistido, upload abusivo). A diária pega o que
// escapou de execuções que falharam.
crons.hourly('purge orphan uploads', { minuteUTC: 17 }, internal.uploads.purgeOrphans, {});
crons.daily(
  'purge orphan uploads (deep)',
  { hourUTC: 6, minuteUTC: 47 },
  internal.uploads.purgeOrphans,
  { windowMs: ORPHAN_DEEP_WINDOW_MS }
);

// Sessões vencidas e buckets de rate limit parados.
crons.daily(
  'purge expired sessions and rate limits',
  { hourUTC: 7, minuteUTC: 30 },
  internal.authInternal.purgeExpired,
  {}
);

// Recibos do Expo Push: apaga aparelhos que não existem mais (app desinstalado, token trocado).
crons.interval('check push receipts', { minutes: 30 }, internal.push.checkReceipts, {});

// Atividade da comunidade com mais de 60 dias.
crons.daily(
  'purge old notifications',
  { hourUTC: 8, minuteUTC: 0 },
  internal.notifications.purgeOld,
  {}
);

// Presença em eventos: os nomes saem 3 dias depois do fim (só o total fica).
crons.daily(
  'purge ended event attendance',
  { hourUTC: 8, minuteUTC: 30 },
  internal.eventAttendance.purgeEnded,
  {}
);

// Catálogo de turmas: fica só o semestre corrente, o anterior e os futuros.
crons.weekly(
  'purge old course offerings',
  { dayOfWeek: 'sunday', hourUTC: 9, minuteUTC: 15 },
  internal.courseCatalog.purgeOld,
  {}
);

export default crons;

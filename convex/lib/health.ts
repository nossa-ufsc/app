/**
 * Regras do monitoramento dos pipelines (ver `convex/health.ts`). Funções puras, sem banco,
 * cobertas por `scripts/health.test.ts`.
 *
 * Dois sinais separados, porque o Convex só grava quando o conteúdo muda (`updatedAt` de
 * menu/calendário/ônibus fica parado semanas sem nada estar errado):
 * - o job rodou? → avisos de execução (`pipelineRuns`, mandados pelo VPS) e chamadas às
 *   rotas de ingestão (`pipelineSignals`, para o ônibus, que roda no GitHub Actions);
 * - o dado vale pra hoje? → `diaFinal` do cardápio, envio do catálogo travado, filas.
 *
 * Horários em Brasília. O Brasil não tem horário de verão desde 2019: UTC−3 fixo.
 */

const BRT_OFFSET_MS = 3 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Data/hora de Brasília lida com os getters UTC de um Date deslocado. */
const toBrt = (ms: number) => new Date(ms - BRT_OFFSET_MS);

export const brtDayKey = (ms: number) => toBrt(ms).toISOString().slice(0, 10);

export const formatBrt = (ms: number) => {
  const d = toBrt(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
};

export interface JobSchedule {
  /** Dias da semana em Brasília (0 = domingo). */
  weekdays: number[];
  /** Horários do cron em Brasília, `HH:MM`. */
  times: string[];
  /** Quanto esperar depois do horário antes de acusar que não rodou. */
  graceMs: number;
}

export type JobSource = 'heartbeat' | 'ingest';

export interface MonitoredJob {
  key: string;
  label: string;
  /** `heartbeat`: aviso do VPS ao fim do run. `ingest`: chamada à rota de ingestão. */
  source: JobSource;
  /** Rota de ingestão que o job alimenta (`pipelineSignals.source`). */
  signalKey: string;
  schedule: JobSchedule;
}

const WEEKDAYS = [1, 2, 3, 4, 5];
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

/** Crons do VPS (/etc/cron.d, fuso America/Sao_Paulo) e workflow do ônibus no GitHub. */
export const MONITORED_JOBS: MonitoredJob[] = [
  {
    key: 'cardapios',
    signalKey: 'menu',
    label: 'Cardápios (VPS)',
    source: 'heartbeat',
    // 6 RUs × até 3 tentativas de 5 min: pode levar mais de uma hora.
    schedule: { weekdays: WEEKDAYS, times: ['11:07'], graceMs: 3 * HOUR },
  },
  {
    key: 'calendario',
    signalKey: 'calendar',
    label: 'Calendário acadêmico (VPS)',
    source: 'heartbeat',
    schedule: { weekdays: [1], times: ['13:00'], graceMs: 2 * HOUR },
  },
  {
    key: 'noticias',
    signalKey: 'events',
    label: 'Notícias e eventos UFSC (VPS)',
    source: 'heartbeat',
    schedule: { weekdays: EVERY_DAY, times: ['06:13', '15:13'], graceMs: 2 * HOUR },
  },
  {
    key: 'turmas',
    signalKey: 'catalog',
    label: 'Catálogo de turmas (VPS)',
    source: 'heartbeat',
    schedule: { weekdays: EVERY_DAY, times: ['06:37'], graceMs: 3 * HOUR },
  },
  {
    key: 'onibus',
    signalKey: 'onibus',
    label: 'Ônibus (GitHub Actions)',
    source: 'ingest',
    // O agendador do GitHub atrasa horas em dia cheio; o retry.yml ainda tenta de novo.
    schedule: { weekdays: EVERY_DAY, times: ['06:23'], graceMs: 8 * HOUR },
  },
];

/**
 * Último horário agendado cuja tolerância já passou (até 8 dias para trás). Um run que
 * começou a partir dele (com folga de 10 min para relógio adiantado) conta como em dia.
 */
export function lastDueRun(schedule: JobSchedule, now: number): number | null {
  const limit = now - schedule.graceMs;
  const base = toBrt(limit);
  for (let back = 0; back <= 8; back++) {
    const day = new Date(
      Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() - back)
    );
    if (!schedule.weekdays.includes(day.getUTCDay())) continue;
    const candidates = schedule.times
      .map((time) => {
        const [h, m] = time.split(':').map(Number);
        return day.getTime() + h * HOUR + m * MINUTE + BRT_OFFSET_MS;
      })
      .filter((t) => t <= limit)
      .sort((a, b) => b - a);
    if (candidates.length) return candidates[0];
  }
  return null;
}

/** RUs que o app mostra; `closed` espelha `closure` em features/menu/utils/restaurants.ts. */
export const RESTAURANTS: { key: string; label: string; closed?: boolean }[] = [
  { key: 'florianopolis', label: 'RU Trindade' },
  { key: 'cca', label: 'RU CCA' },
  { key: 'joinville', label: 'RU Joinville' },
  { key: 'ararangua', label: 'RU Araranguá', closed: true },
  { key: 'curitibanos', label: 'RU Curitibanos' },
  { key: 'blumenau', label: 'RU Blumenau' },
];

/** `dd/mm/yyyy` ou `d/m/yyyy` (Joinville) → `yyyy-mm-dd`. */
export function parseMenuDate(value: string | null | undefined): string | null {
  const match = value?.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  const [, d, m, y] = match;
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

export interface RunSummary {
  job: string;
  startedAt: number;
  finishedAt: number;
  exitCode: number;
  failedItems: string[];
  tail: string;
}

export interface MenuSummary {
  restaurantKey: string;
  kind: 'days' | 'image';
  imageUrl: string | null;
  diaInicial: string | null;
  diaFinal: string | null;
  updatedAt: number;
}

export interface HealthSnapshot {
  /** Último run por job (`heartbeat`). */
  runs: Record<string, RunSummary | undefined>;
  /** Última chamada por rota de ingestão (`ingest`). */
  signals: Record<string, number | undefined>;
  menus: MenuSummary[];
  /** Envios do catálogo travados no meio (`pending:<syncId>`). */
  catalogPending: { semester: number; campus: string; since: number }[];
  moderation: {
    pendingNativeEvents: number;
    oldestPendingEventAt: number | null;
    hiddenContent: number;
    oldestHiddenAt: number | null;
  };
}

export type Severity = 'error' | 'warning';

export interface HealthIssue {
  /** Identidade estável: o alerta abre uma vez e fecha quando a chave some. */
  key: string;
  severity: Severity;
  message: string;
}

/** Um run do cardápio com falha só em RU fechado não é problema. */
const CLOSED_RESTAURANTS = new Set(RESTAURANTS.filter((r) => r.closed).map((r) => r.key));

export const MODERATION_STALE_MS = 5 * DAY;
export const CATALOG_STUCK_MS = 2 * HOUR;
/**
 * O cardápio do dia sai às 11:07 (com retentativas, até ~14:07). Antes disso, e no fim de
 * semana, o cardápio precisa cobrir só o último dia útil: o alerta de sexta segue aberto no
 * sábado em vez de "voltar" e reabrir na segunda.
 */
const MENU_CHECK_FROM_MINUTES = 14 * 60 + 15;
const IMAGE_MENU_MAX_AGE_MS = 9 * DAY;

/** Dia (yyyy-mm-dd, Brasília) que o cardápio precisa cobrir agora. */
export function menuReferenceDay(now: number): string {
  const brtNow = toBrt(now);
  const minutes = brtNow.getUTCHours() * 60 + brtNow.getUTCMinutes();
  let day = new Date(Date.UTC(brtNow.getUTCFullYear(), brtNow.getUTCMonth(), brtNow.getUTCDate()));
  const isWeekday = (d: Date) => WEEKDAYS.includes(d.getUTCDay());
  if (!isWeekday(day) || minutes < MENU_CHECK_FROM_MINUTES) {
    do day = new Date(day.getTime() - DAY);
    while (!isWeekday(day));
  }
  return day.toISOString().slice(0, 10);
}

export function evaluateHealth(snapshot: HealthSnapshot, now: number): HealthIssue[] {
  const found: HealthIssue[] = [];
  const issues = {
    push(issue: HealthIssue) {
      if (!found.some((i) => i.key === issue.key)) found.push(issue);
    },
  };

  for (const job of MONITORED_JOBS) {
    const due = lastDueRun(job.schedule, now);
    const lastAt =
      job.source === 'heartbeat' ? snapshot.runs[job.key]?.startedAt : snapshot.signals[job.key];
    if (due !== null && (lastAt === undefined || lastAt < due - 10 * MINUTE)) {
      issues.push({
        key: `silent:${job.key}`,
        severity: 'error',
        message: `${job.label}: não rodou desde ${lastAt ? formatBrt(lastAt) : 'nunca'} (esperado ${formatBrt(due)})`,
      });
    }

    const run = job.source === 'heartbeat' ? snapshot.runs[job.key] : undefined;
    if (!run) continue;
    const failedItems = [...new Set(run.failedItems)];
    if (run.exitCode === 0 && !failedItems.length) continue;
    if (failedItems.length) {
      // Só o cardápio conhece RU fechado. O runner sai com o nº de RUs que falharam:
      // exit diferente disso é crash no meio, e aí o job inteiro conta como falha.
      const isMenu = job.key === 'cardapios';
      const relevant = isMenu
        ? failedItems.filter((item) => !CLOSED_RESTAURANTS.has(item))
        : failedItems;
      const crashed = isMenu && run.exitCode !== 0 && run.exitCode !== failedItems.length;
      if (crashed) {
        issues.push({
          key: `failed:${job.key}`,
          severity: 'error',
          message: `${job.label}: run de ${formatBrt(run.startedAt)} parou no meio (exit ${run.exitCode})`,
        });
      }
      for (const item of relevant) {
        issues.push({
          key: `failed:${job.key}:${item}`,
          severity: 'error',
          message: `${job.label}: ${item} falhou no run de ${formatBrt(run.startedAt)}`,
        });
      }
      continue;
    }
    issues.push({
      key: `failed:${job.key}`,
      severity: 'error',
      message: `${job.label}: run de ${formatBrt(run.startedAt)} terminou com erro (exit ${run.exitCode})`,
    });
  }

  {
    const today = menuReferenceDay(now);
    for (const restaurant of RESTAURANTS) {
      if (restaurant.closed) continue;
      const menu = snapshot.menus.find((m) => m.restaurantKey === restaurant.key);
      const key = `menu:${restaurant.key}`;
      if (!menu) {
        issues.push({ key, severity: 'error', message: `${restaurant.label}: sem cardápio` });
      } else if (menu.kind === 'image') {
        if (now - menu.updatedAt > IMAGE_MENU_MAX_AGE_MS) {
          issues.push({
            key,
            severity: 'warning',
            message: `${restaurant.label}: imagem do cardápio sem mudar desde ${formatBrt(menu.updatedAt)}`,
          });
        }
      } else {
        const end = parseMenuDate(menu.diaFinal);
        if (!end) {
          issues.push({
            key,
            severity: 'error',
            message: `${restaurant.label}: cardápio sem data final válida`,
          });
        } else if (end < today) {
          issues.push({
            key,
            severity: 'error',
            message: `${restaurant.label}: cardápio vencido (${menu.diaInicial} → ${menu.diaFinal})`,
          });
        }
      }
    }
  }

  for (const stuck of snapshot.catalogPending) {
    if (now - stuck.since < CATALOG_STUCK_MS) continue;
    issues.push({
      key: `catalog-stuck:${stuck.semester}:${stuck.campus}`,
      severity: 'warning',
      message: `Catálogo de turmas ${stuck.semester} ${stuck.campus}: envio parado no meio desde ${formatBrt(stuck.since)}`,
    });
  }

  const { moderation } = snapshot;
  if (
    moderation.oldestPendingEventAt !== null &&
    now - moderation.oldestPendingEventAt > MODERATION_STALE_MS
  ) {
    issues.push({
      key: 'moderation:events',
      severity: 'warning',
      message: `${moderation.pendingNativeEvents} evento(s) do app novo esperando moderação desde ${formatBrt(moderation.oldestPendingEventAt)}`,
    });
  }
  if (moderation.oldestHiddenAt !== null && now - moderation.oldestHiddenAt > MODERATION_STALE_MS) {
    issues.push({
      key: 'moderation:hidden',
      severity: 'warning',
      message: `${moderation.hiddenContent} conteúdo(s) oculto(s) por denúncia sem revisão desde ${formatBrt(moderation.oldestHiddenAt)}`,
    });
  }

  return found;
}

/** Tira do log o que parece credencial antes de guardar (o tail vai para o relatório). */
export function redactLog(text: string, maxChars = 4000): string {
  const redacted = text
    .replace(/(authorization:\s*)?(bearer|basic)\s+[^\s"']+/gi, '[redigido]')
    .replace(/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{5,}/g, '[redigido]')
    .replace(
      /\b((?:[a-z0-9_]*(?:key|token|secret|password|apikey))["']?\s*[=:]\s*["']?)[^\s"',}]+/gi,
      '$1[redigido]'
    )
    .replace(/(:\/\/)[^/\s:@]+:[^/\s@]+@/g, '$1[redigido]@')
    .replace(/\b[a-f0-9]{32,}\b/gi, '[redigido]')
    .replace(/\b(?:gh[pousr]_|sbp_|sk-)[A-Za-z0-9_-]{16,}/g, '[redigido]')
    .replace(/\b(?:prod|dev|preview):[\w-]+\|\S+/g, '[redigido]');
  return redacted.length > maxChars ? redacted.slice(-maxChars) : redacted;
}

/** Texto da notificação (ntfy): o que abriu, o que voltou ao normal e o que segue aberto. */
export function formatAlertMessage(input: {
  opened: HealthIssue[];
  resolved: { message: string }[];
  stillOpen: HealthIssue[];
}): { title: string; body: string; priority: 'high' | 'default'; tags: string } | null {
  const { opened, resolved, stillOpen } = input;
  if (!opened.length && !resolved.length && !stillOpen.length) return null;
  const lines: string[] = [];
  if (opened.length) lines.push(...opened.map((i) => `❌ ${i.message}`));
  if (stillOpen.length) lines.push(...stillOpen.map((i) => `⏳ ainda: ${i.message}`));
  if (resolved.length) lines.push(...resolved.map((i) => `✅ voltou: ${i.message}`));
  const title = opened.length
    ? `Nossa UFSC: ${opened.length} problema(s) novo(s)`
    : stillOpen.length
      ? `Nossa UFSC: ${stillOpen.length} problema(s) ainda aberto(s)`
      : 'Nossa UFSC: tudo normalizado';
  return {
    title,
    body: lines.join('\n'),
    priority: opened.length ? 'high' : 'default',
    tags: opened.length ? 'rotating_light' : stillOpen.length ? 'warning' : 'white_check_mark',
  };
}

export const REMIND_AFTER_MS = 3 * DAY;

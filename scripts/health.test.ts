/** Regras do monitoramento dos pipelines (convex/lib/health.ts). `bun test scripts/health.test.ts`. */
import { describe, expect, test } from 'bun:test';

import {
  MONITORED_JOBS,
  evaluateHealth,
  formatAlertMessage,
  lastDueRun,
  menuReferenceDay,
  parseMenuDate,
  redactLog,
  type HealthSnapshot,
} from '../convex/lib/health';

/** Horário de Brasília (UTC−3) → epoch. */
const brt = (iso: string) => Date.parse(`${iso}-03:00`);

const schedule = (key: string) => MONITORED_JOBS.find((j) => j.key === key)!.schedule;

const run = (job: string, startedAt: number, exitCode = 0, failedItems: string[] = []) => ({
  job,
  startedAt,
  finishedAt: startedAt + 60_000,
  exitCode,
  failedItems,
  tail: '',
});

const menu = (restaurantKey: string, diaInicial: string, diaFinal: string) => ({
  restaurantKey,
  kind: 'days' as const,
  imageUrl: null,
  diaInicial,
  diaFinal,
  updatedAt: brt('2026-12-07T11:10:00'),
});

/** Segunda 07/12/2026 às 18:30, tudo em dia. */
const NOW = brt('2026-12-07T18:30:00');
const healthy = (): HealthSnapshot => ({
  runs: {
    cardapios: run('cardapios', brt('2026-12-07T11:07:00'), 0),
    calendario: run('calendario', brt('2026-12-07T13:00:00')),
    noticias: run('noticias', brt('2026-12-07T15:13:00')),
    turmas: run('turmas', brt('2026-12-07T06:37:00')),
  },
  signals: { onibus: brt('2026-12-07T06:40:00') },
  menus: [
    menu('florianopolis', '07/12/2026', '13/12/2026'),
    menu('cca', '07/12/2026', '11/12/2026'),
    menu('joinville', '7/12/2026', '13/12/2026'),
    menu('ararangua', '23/11/2026', '29/11/2026'),
    menu('curitibanos', '07/12/2026', '13/12/2026'),
    {
      restaurantKey: 'blumenau',
      kind: 'image',
      imageUrl: 'https://ru.blumenau.ufsc.br/cardapio0712.png',
      diaInicial: null,
      diaFinal: null,
      updatedAt: brt('2026-12-07T11:10:00'),
    },
  ],
  catalogPending: [],
  moderation: {
    pendingNativeEvents: 0,
    oldestPendingEventAt: null,
    hiddenContent: 0,
    oldestHiddenAt: null,
  },
});

const keys = (snapshot: HealthSnapshot, now = NOW) =>
  evaluateHealth(snapshot, now).map((issue) => issue.key);

describe('lastDueRun', () => {
  test('cardápio: antes da tolerância de hoje, vale o da sexta', () => {
    const due = lastDueRun(schedule('cardapios'), brt('2026-12-07T12:30:00'));
    expect(due).toBe(brt('2026-12-04T11:07:00'));
  });

  test('cardápio: depois da tolerância, vale o de hoje', () => {
    expect(lastDueRun(schedule('cardapios'), brt('2026-12-07T14:30:00'))).toBe(
      brt('2026-12-07T11:07:00')
    );
  });

  test('notícias: pega o horário mais recente do dia', () => {
    expect(lastDueRun(schedule('noticias'), brt('2026-12-07T18:30:00'))).toBe(
      brt('2026-12-07T15:13:00')
    );
    expect(lastDueRun(schedule('noticias'), brt('2026-12-07T12:00:00'))).toBe(
      brt('2026-12-07T06:13:00')
    );
  });

  test('calendário: semanal, na segunda', () => {
    expect(lastDueRun(schedule('calendario'), brt('2026-12-10T09:00:00'))).toBe(
      brt('2026-12-07T13:00:00')
    );
  });

  test('virada do dia em UTC não muda o dia de Brasília', () => {
    // 22:30 BRT = 01:30 UTC do dia seguinte.
    expect(lastDueRun(schedule('turmas'), brt('2026-12-07T22:30:00'))).toBe(
      brt('2026-12-07T06:37:00')
    );
  });
});

describe('evaluateHealth', () => {
  test('tudo em dia: sem problemas (RU fechado não conta)', () => {
    expect(keys(healthy())).toEqual([]);
  });

  test('job que não rodou acusa silêncio', () => {
    const snapshot = healthy();
    snapshot.runs.noticias = run('noticias', brt('2026-12-06T15:13:00'));
    expect(keys(snapshot)).toEqual(['silent:noticias']);
  });

  test('job que nunca avisou acusa silêncio', () => {
    const snapshot = healthy();
    delete snapshot.runs.turmas;
    expect(keys(snapshot)).toEqual(['silent:turmas']);
  });

  test('ônibus usa a última chamada da ingestão', () => {
    const snapshot = healthy();
    snapshot.signals.onibus = brt('2026-12-05T07:00:00');
    expect(keys(snapshot)).toEqual(['silent:onibus']);
  });

  test('falha de um RU vira um alerta por RU, ignorando o fechado', () => {
    const snapshot = healthy();
    snapshot.runs.cardapios = run('cardapios', brt('2026-12-07T11:07:00'), 2, [
      'ararangua',
      'curitibanos',
    ]);
    expect(keys(snapshot)).toEqual(['failed:cardapios:curitibanos']);
  });

  test('falha só no RU fechado não alerta', () => {
    const snapshot = healthy();
    snapshot.runs.cardapios = run('cardapios', brt('2026-12-07T11:07:00'), 1, ['ararangua']);
    expect(keys(snapshot)).toEqual([]);
  });

  test('exit diferente de zero sem itens vira falha do job', () => {
    const snapshot = healthy();
    snapshot.runs.calendario = run('calendario', brt('2026-12-07T13:00:00'), 1);
    expect(keys(snapshot)).toEqual(['failed:calendario']);
  });

  test('cardápio vencido em dia útil depois das 14:15', () => {
    const snapshot = healthy();
    snapshot.menus[4] = menu('curitibanos', '30/11/2026', '06/12/2026');
    expect(keys(snapshot)).toEqual(['menu:curitibanos']);
  });

  test('antes das 14:15 e no fim de semana, basta cobrir o último dia útil', () => {
    const snapshot = healthy();
    snapshot.menus[1] = menu('cca', '30/11/2026', '04/12/2026');
    snapshot.runs.noticias = run('noticias', brt('2026-12-07T06:13:00'));
    expect(keys(snapshot, brt('2026-12-07T08:00:00'))).toEqual([]);
    expect(keys(snapshot, brt('2026-12-07T14:30:00'))).toEqual(['menu:cca']);
    const saturday = healthy();
    saturday.menus[1] = menu('cca', '30/11/2026', '04/12/2026');
    saturday.runs = {
      cardapios: run('cardapios', brt('2026-12-04T11:07:00')),
      calendario: run('calendario', brt('2026-11-30T13:00:00')),
      noticias: run('noticias', brt('2026-12-05T15:13:00')),
      turmas: run('turmas', brt('2026-12-05T06:37:00')),
    };
    saturday.signals.onibus = brt('2026-12-05T06:40:00');
    expect(keys(saturday, brt('2026-12-05T18:30:00'))).toEqual([]);
    // Vencido já na sexta: continua aberto no fim de semana (não "volta" e reabre).
    saturday.menus[4] = menu('curitibanos', '23/11/2026', '29/11/2026');
    expect(keys(saturday, brt('2026-12-05T12:30:00'))).toEqual(['menu:curitibanos']);
  });

  test('menuReferenceDay', () => {
    expect(menuReferenceDay(brt('2026-12-07T14:30:00'))).toBe('2026-12-07');
    expect(menuReferenceDay(brt('2026-12-07T09:00:00'))).toBe('2026-12-04');
    expect(menuReferenceDay(brt('2026-12-06T20:00:00'))).toBe('2026-12-04');
    expect(menuReferenceDay(brt('2027-01-01T15:00:00'))).toBe('2027-01-01');
  });

  test('itens repetidos viram um alerta só; falha de outro job não some por RU fechado', () => {
    const snapshot = healthy();
    snapshot.runs.cardapios = run('cardapios', brt('2026-12-07T11:07:00'), 1, [
      'curitibanos',
      'curitibanos',
    ]);
    snapshot.runs.noticias = run('noticias', brt('2026-12-07T15:13:00'), 1, ['ararangua']);
    expect(keys(snapshot)).toEqual(['failed:cardapios:curitibanos', 'failed:noticias:ararangua']);
  });

  test('cardápio que quebrou no meio (exit ≠ nº de falhas) conta como falha do job', () => {
    const snapshot = healthy();
    snapshot.runs.cardapios = run('cardapios', brt('2026-12-07T11:07:00'), 137, ['ararangua']);
    expect(keys(snapshot)).toEqual(['failed:cardapios']);
  });

  test('cardápio sem data final e imagem parada', () => {
    const snapshot = healthy();
    snapshot.menus[0] = { ...menu('florianopolis', '07/12/2026', ''), diaFinal: null };
    snapshot.menus[5] = { ...snapshot.menus[5], updatedAt: brt('2026-11-25T11:10:00') };
    expect(keys(snapshot)).toEqual(['menu:florianopolis', 'menu:blumenau']);
  });

  test('catálogo travado no meio do envio só depois de 2h', () => {
    const snapshot = healthy();
    snapshot.catalogPending = [
      { semester: 20271, campus: 'FLORIANOPOLIS', since: NOW - 30 * 60_000 },
      { semester: 20271, campus: 'JOINVILLE', since: NOW - 3 * 3_600_000 },
    ];
    expect(keys(snapshot)).toEqual(['catalog-stuck:20271:JOINVILLE']);
  });

  test('filas de moderação paradas há mais de 5 dias', () => {
    const snapshot = healthy();
    snapshot.moderation = {
      pendingNativeEvents: 2,
      oldestPendingEventAt: NOW - 6 * 86_400_000,
      hiddenContent: 1,
      oldestHiddenAt: NOW - 86_400_000,
    };
    expect(keys(snapshot)).toEqual(['moderation:events']);
  });
});

describe('utilitários', () => {
  test('parseMenuDate aceita dd/mm/yyyy e d/m/yyyy', () => {
    expect(parseMenuDate('07/12/2026')).toBe('2026-12-07');
    expect(parseMenuDate('7/12/2026')).toBe('2026-12-07');
    expect(parseMenuDate('Farofa')).toBeNull();
    expect(parseMenuDate(null)).toBeNull();
  });

  test('redactLog remove credenciais e corta o tamanho', () => {
    const log = [
      'curl -H "Authorization: Bearer abc.def-123"',
      'SUPABASE_KEY=eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.abcdefghijk',
      'token 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      '{"apiKey": "segredo123", "url": "https://user:senha@host.com/x"}',
      'OK florianopolis',
    ].join('\n');
    const out = redactLog(log);
    expect(out).not.toContain('abc.def-123');
    expect(out).not.toContain('eyJhbGci');
    expect(out).not.toContain('0123456789abcdef');
    expect(out).toContain('OK florianopolis');
    expect(out).not.toContain('segredo123');
    expect(out).not.toContain('senha');
    expect(redactLog('x'.repeat(5000)).length).toBe(4000);
  });

  test('formatAlertMessage', () => {
    expect(formatAlertMessage({ opened: [], resolved: [], stillOpen: [] })).toBeNull();
    const message = formatAlertMessage({
      opened: [{ key: 'a', severity: 'error', message: 'RU Curitibanos: cardápio vencido' }],
      resolved: [{ message: 'Ônibus: não rodou' }],
      stillOpen: [],
    })!;
    expect(message.priority).toBe('high');
    expect(message.title).toContain('1 problema');
    expect(message.body).toContain('✅ voltou: Ônibus: não rodou');
  });
});

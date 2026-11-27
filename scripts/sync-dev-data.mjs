#!/usr/bin/env node
/**
 * Popula o deployment Convex de DEV com os cardápios do RU e os eventos reais
 * de produção (Supabase). Se a produção não responder, usa as fixtures em
 * `scripts/fixtures/`, com as datas trazidas para a semana atual.
 *
 * Uso: `bun run dev:data` (também roda antes de `bun run dev`).
 *
 * A chave service role do Supabase (necessária para ler eventos por causa do
 * RLS) fica só no `.env` local: o script roda na sua máquina e envia os dados
 * prontos com `npx convex run`, nada sensível vai para o Convex.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES = join(ROOT, 'scripts', 'fixtures');
const DAY_MS = 24 * 60 * 60 * 1000;

function loadEnv() {
  const env = {};
  for (const file of ['.env', '.env.local']) {
    const path = join(ROOT, file);
    if (!existsSync(path)) continue;
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (match) env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
    }
  }
  return { ...env, ...process.env };
}

const env = loadEnv();

if (!env.CONVEX_DEPLOYMENT?.startsWith('dev:')) {
  console.error(
    `[dev-data] CONVEX_DEPLOYMENT não é de dev (${env.CONVEX_DEPLOYMENT ?? 'vazio'}). Nada foi enviado.`
  );
  process.exit(1);
}

function convexRun(fn, args) {
  execFileSync('npx', ['convex', 'run', fn, JSON.stringify(args)], {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}

async function supabaseGet(path, key) {
  if (!env.EXPO_PUBLIC_SUPABASE_URL || !key) throw new Error('Supabase não configurado no .env');
  const res = await fetch(`${env.EXPO_PUBLIC_SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
  return res.json();
}

// ---------------------------------------------------------------- cardápios

const pick = (obj, keys) =>
  Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));

/** Mantém só os campos aceitos pelo `menuValidator` do Convex. */
function sanitizeMenu(menu) {
  const cardapio = Array.isArray(menu.cardapio)
    ? menu.cardapio.map((day) => ({
        ...pick(day, ['dia', 'data', 'itens', 'cafe']),
        ...(day.pratos
          ? {
              pratos: day.pratos.map((d) =>
                pick(d, ['nome', 'categoria', 'refeicao', 'alergenos', 'ingredientes'])
              ),
            }
          : {}),
      }))
    : { url_imagem: menu.cardapio.url_imagem };

  return {
    ...pick(menu, ['versao', 'refeicoes', 'fonteUrl', 'atualizadoEm']),
    cardapio,
    diaInicial: menu.diaInicial ?? null,
    diaFinal: menu.diaFinal ?? null,
  };
}

const formatBR = (date) =>
  `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;

/** Move o cardápio da fixture para a semana atual (segunda a domingo). */
function rebaseMenuToThisWeek(menu) {
  const monday = new Date();
  monday.setHours(12, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  if (!Array.isArray(menu.cardapio)) return menu;
  const cardapio = menu.cardapio.map((day, idx) => ({
    ...day,
    data: formatBR(new Date(monday.getTime() + idx * DAY_MS)),
  }));
  return {
    ...menu,
    cardapio,
    diaInicial: cardapio[0]?.data ?? null,
    diaFinal: cardapio[cardapio.length - 1]?.data ?? null,
  };
}

async function loadMenus() {
  try {
    const rows = await supabaseGet('menus?select=campus,menu', env.EXPO_PUBLIC_SUPABASE_ANON_KEY);
    if (!rows.length) throw new Error('nenhum cardápio retornado');
    return {
      source: 'produção',
      menus: rows.map((r) => ({ restaurantKey: r.campus, menu: r.menu })),
    };
  } catch (error) {
    console.warn(
      `[dev-data] Cardápios de produção indisponíveis (${error.message}). Usando fixture.`
    );
    const fixture = JSON.parse(readFileSync(join(FIXTURES, 'dev-menu.json'), 'utf8'));
    return {
      source: 'fixture local',
      menus: [{ restaurantKey: fixture.restaurantKey, menu: rebaseMenuToThisWeek(fixture.menu) }],
    };
  }
}

// ------------------------------------------------------------------ eventos

const SOURCES = new Set(['user', 'cheers', 'ufsc']);

function toPipelineEvent(row) {
  return {
    externalId: row.source_id || `supabase:${row.id}`,
    name: row.name,
    startDate: row.start_date,
    endDate: row.end_date,
    location: row.location ?? '',
    ...(row.image_url ? { imageUrl: row.image_url } : {}),
    campus: row.campus,
    createdByName: row.created_by?.name ?? 'Nossa UFSC',
    ticketUrl: row.ticket_url ?? null,
    status: 'approved',
    source: SOURCES.has(row.source) ? row.source : 'user',
    description: row.description ?? null,
    tags: row.tags ?? null,
    category: row.category ?? null,
    infoUrl: row.info_url ?? null,
    isFree: row.is_free ?? null,
    isAllDay: !!row.is_all_day,
    instagramUrl: row.instagram_url ?? null,
    ageRating: row.age_rating ?? null,
  };
}

/** Desloca as datas da fixture para que o primeiro evento seja amanhã. */
function rebaseFixtureEvents(rows) {
  const first = Math.min(...rows.map((r) => new Date(r.start_date).getTime()));
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const shift = Math.round((tomorrow.getTime() - first) / DAY_MS) * DAY_MS;
  const move = (iso) => new Date(new Date(iso).getTime() + shift).toISOString();
  return rows.map((r) => ({ ...r, start_date: move(r.start_date), end_date: move(r.end_date) }));
}

async function loadEvents() {
  try {
    const key = env.SUPABASE_SERVICE_ROLE_KEY ?? env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
    const since = new Date(Date.now() - DAY_MS).toISOString();
    const rows = await supabaseGet(
      `events?select=*&status=eq.approved&end_date=gte.${since}&order=start_date.asc`,
      key
    );
    if (!rows.length) throw new Error('nenhum evento retornado');
    return { source: 'produção', events: rows.map(toPipelineEvent) };
  } catch (error) {
    console.warn(
      `[dev-data] Eventos de produção indisponíveis (${error.message}). Usando fixture.`
    );
    const rows = JSON.parse(readFileSync(join(FIXTURES, 'dev-events.json'), 'utf8'));
    return { source: 'fixture local', events: rebaseFixtureEvents(rows).map(toPipelineEvent) };
  }
}

// --------------------------------------------------------------------- main

const [menus, events] = await Promise.all([loadMenus(), loadEvents()]);

let failed = false;

for (const { restaurantKey, menu } of menus.menus) {
  try {
    convexRun('menus:upsertFromPipeline', { restaurantKey, menu: sanitizeMenu(menu) });
  } catch {
    failed = true;
    console.warn(`[dev-data] Falha ao gravar o cardápio de ${restaurantKey}.`);
  }
}
console.log(`[dev-data] ${menus.menus.length} cardápio(s) de ${menus.source}`);

const CHUNK = 40;
for (let i = 0; i < events.events.length; i += CHUNK) {
  try {
    convexRun('events:upsertManyFromPipeline', { events: events.events.slice(i, i + CHUNK) });
  } catch {
    failed = true;
    console.warn(`[dev-data] Falha ao gravar eventos ${i + 1}–${i + CHUNK}.`);
  }
}
console.log(`[dev-data] ${events.events.length} evento(s) de ${events.source}`);

// Não bloqueia o `bun run dev`: o app sobe mesmo se a sincronização falhar.
if (failed) console.warn('[dev-data] Sincronização parcial; veja os avisos acima.');

import { SignJWT, importPKCS8 } from 'jose';
import { action } from './_generated/server';
import { internal } from './_generated/api';
import { ConvexError, v } from 'convex/values';
import { DEMO_ROOM_SEMESTER } from './authInternal';
import { campusFromSchedule, DEFAULT_CAMPUS, inferHomeCampus, type Campus } from './lib/campus';
import {
  DEMO_REVIEWER_SUBJECTS,
  parseCAGRSubjects,
  type ParsedSubject,
  type RawCAGRResponse,
} from './lib/cagr';
import type { Id } from './_generated/dataModel';

const UFSC_CAS = 'https://sistemas.ufsc.br';
const CAGR_API_URL = 'https://ws.ufsc.br/rest/CAGRUsuarioService/';

const JWT_TTL_SECONDS = 60 * 60; // 1 hora
// 180 dias: precisa sobreviver às férias de verão (~80 dias sem abrir o app).
const REFRESH_TTL_MS = 1000 * 60 * 60 * 24 * 180;

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generateRefreshToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function signAccessJwt(
  userId: Id<'users'>,
  sessionId: Id<'authSessions'>
): Promise<{ jwt: string; expiresAt: number }> {
  const privateKeyPem = process.env.AUTH_PRIVATE_KEY_PKCS8;
  if (!privateKeyPem) {
    throw new Error(
      'AUTH_PRIVATE_KEY_PKCS8 não configurado no Convex. Rode `node scripts/generate-convex-auth-keys.mjs`.'
    );
  }

  const normalizedPem = privateKeyPem.replace(/\\n/g, '\n');
  const key = await importPKCS8(normalizedPem, 'RS256');
  const issuer = process.env.AUTH_ISSUER ?? 'https://nossa-ufsc.app';
  const kid = process.env.AUTH_KEY_ID ?? 'nossa-ufsc-key-1';
  const nowSeconds = Math.floor(Date.now() / 1000);
  const expSeconds = nowSeconds + JWT_TTL_SECONDS;

  // `sid` prende o aparelho de push à sessão: revogar a sessão apaga o aparelho.
  const jwt = await new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid })
    .setSubject(userId)
    .setIssuer(issuer)
    .setAudience('nossa-ufsc')
    .setIssuedAt(nowSeconds)
    .setExpirationTime(expSeconds)
    .sign(key);

  return { jwt, expiresAt: expSeconds * 1000 };
}

export interface AuthExchangeResult {
  jwt: string;
  refreshToken: string;
  expiresAt: number;
  cagrAccessToken: string | null;
  /** false: idUFSC sem graduação no CAGR (pós, por exemplo); a grade é manual. */
  cagrLinked: boolean;
  user: {
    id: string;
    convexUserId: Id<'users'>;
    name: string;
    displayName: string;
    enrollmentNumber: string;
    isNewUser: boolean;
    profileCompleted: boolean;
    /** Campus de vínculo, decidido no servidor. O app começa mostrando este campus. */
    campus: Campus;
  };
  semester: number | null;
  subjects: ParsedSubject[];
}

/**
 * Troca o `code` OAuth do CAS UFSC pelo access_token no servidor (mantendo
 * `CAGR_CLIENT_SECRET` fora do app), consulta aluno + grade no CAGR, sincroniza
 * `users` e `enrollments` e emite um JWT RS256 válido para o Convex Auth.
 */

/**
 * Extrai o curso do payload de `getInformacaoAluno`. O formato exato não é
 * documentado, então aceitamos os nomes de campo mais prováveis (planos ou
 * dentro de um objeto `curso`).
 */
function parseCagrCourse(info: Record<string, unknown>): { course?: string; courseCode?: string } {
  const str = (value: unknown) =>
    typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
  const nested =
    info.curso && typeof info.curso === 'object' ? (info.curso as Record<string, unknown>) : {};

  const name =
    str(info.nomeCurso) ||
    str(info.cursoNome) ||
    str(info.descricaoCurso) ||
    str(nested.nome) ||
    str(nested.nomeCurso) ||
    str(nested.descricao) ||
    (typeof info.curso === 'string' ? str(info.curso) : '');
  const code =
    str(info.codigoCurso) || str(info.cursoCodigo) || str(nested.codigo) || str(nested.codigoCurso);

  return { course: name ? toTitleCase(name) : undefined, courseCode: code || undefined };
}

const LOWERCASE_WORDS = new Set(['da', 'de', 'do', 'das', 'dos', 'e', 'em']);

function toTitleCase(value: string): string {
  return value
    .toLocaleLowerCase('pt-BR')
    .split(/\s+/)
    .map((word, idx) =>
      idx > 0 && LOWERCASE_WORDS.has(word)
        ? word
        : word.charAt(0).toLocaleUpperCase('pt-BR') + word.slice(1)
    )
    .join(' ');
}

/** Abaixo disso o código de revisão é tratado como adivinhável (ver `loginDemoReviewer`). */
const STRONG_REVIEW_CODE_LENGTH = 16;

/** Comparação em tempo constante. */
function safeEqual(a: string, b: string) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** Códigos OAuth do CAS são curtos e sem espaço; o resto é recusado antes de chamar a UFSC. */
const OAUTH_CODE = /^[A-Za-z0-9._~-]{4,512}$/;
const PKCE_VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

/**
 * `redirect_uri` aceitos (env `CAGR_REDIRECT_URIS`, separados por vírgula).
 * Fail closed em produção; apenas em dev (`ALLOW_DEV_LOGIN === 'true'`) permite omitir.
 */
function assertAllowedRedirect(redirectUri: string) {
  const allowed = process.env.CAGR_REDIRECT_URIS?.split(',')
    .map((uri) => uri.trim())
    .filter(Boolean);
  if (!allowed?.length) {
    if (process.env.ALLOW_DEV_LOGIN === 'true') return;
    throw new Error('CAGR_REDIRECT_URIS não configurada no servidor.');
  }
  if (!allowed.includes(redirectUri)) {
    throw new Error('redirect_uri não autorizado.');
  }
}

/** Prefixo das contas sem graduação no CAGR. Não é formato de matrícula, então não colide. */
const IDUFSC_ACCOUNT_PREFIX = 'idufsc:';

interface FetchedStudent {
  enrollmentNumber: string;
  fullName: string;
  course?: string;
  courseCode?: string;
  semester: number | null;
  subjects: ParsedSubject[];
  /** false: a pessoa tem idUFSC mas não é aluno de graduação (pós, por exemplo). Grade manual. */
  cagrLinked: boolean;
  /** Campus de vínculo pelo centro do curso (ver `lib/campus.ts`); null sem CAGR. */
  campus: Campus | null;
  /** HMAC do id do CAS (ver `idufscKeyFor`); ausente se o perfil não respondeu. */
  idufscKey?: string;
  /** O nome veio do CAS (ou é o genérico): não sobrescreve o de uma conta que já existe. */
  nameIsFallback?: boolean;
}

/** Primeiro texto não vazio entre os nomes de atributo dados. */
function pickAttribute(attributes: Record<string, unknown>, names: string[]): string {
  for (const name of names) {
    const raw = attributes[name];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

/**
 * Perfil OAuth do CAS (`/oauth2.0/profile`). Vale para qualquer idUFSC, inclusive quem
 * não está no CAGR. Os atributos podem vir como objeto ou como lista de `{ chave: valor }`.
 */
async function fetchCasProfile(cagrAccessToken: string, timeoutMs?: number) {
  const controller = timeoutMs ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let res: Response;
  try {
    res = await fetch(`${UFSC_CAS}/oauth2.0/profile`, {
      headers: { Authorization: `Bearer ${cagrAccessToken}` },
      signal: controller?.signal,
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (res.status === 401 || res.status === 403) {
    throw new ConvexError({ code: 'CAGR_TOKEN_EXPIRED' });
  }
  if (!res.ok) throw new Error(`Falha ao consultar o perfil no CAS UFSC (${res.status}).`);

  const json = (await res.json().catch(() => ({}))) as { id?: unknown; attributes?: unknown };
  const id = typeof json.id === 'string' || typeof json.id === 'number' ? String(json.id) : '';
  if (!id.trim()) throw new Error('Perfil do CAS UFSC sem identificador.');

  const attributes: Record<string, unknown> = Array.isArray(json.attributes)
    ? Object.assign({}, ...json.attributes.filter((a) => a && typeof a === 'object'))
    : json.attributes && typeof json.attributes === 'object'
      ? (json.attributes as Record<string, unknown>)
      : {};
  const fullName = pickAttribute(attributes, [
    'nomeSocial',
    'nome',
    'nomeCompleto',
    'name',
    'displayName',
    'cn',
  ]);
  return { id: id.trim(), fullName, attributeNames: Object.keys(attributes) };
}

/**
 * Chave estável da pessoa no idUFSC. O id do CAS pode ser o CPF, que tem poucos valores
 * possíveis: um hash simples se reverte por força bruta, então é HMAC com segredo do servidor.
 */
async function idufscKeyFor(casId: string): Promise<string> {
  const secret = process.env.IDUFSC_ID_SECRET;
  if (!secret) throw new Error('IDUFSC_ID_SECRET não configurado no Convex.');
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(casId));
  return Array.from(new Uint8Array(signature).slice(0, 16))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Matrícula (`enrollmentNumber`) da conta que já tem essa chave idUFSC, se houver. */
type IdUfscLookup = (idufscKey: string) => Promise<string | null>;

/**
 * Quem tem idUFSC mas o CAGR não reconhece. Se a chave já pertence a uma conta (um aluno
 * de graduação que foi pra pós, ou o CAGR falhando para um aluno de graduação), entra
 * nela; senão vira uma conta `idufsc:`. Grade manual nos dois casos.
 */
async function fetchIdUfscAccount(
  cagrAccessToken: string,
  lookup: IdUfscLookup
): Promise<FetchedStudent> {
  const profile = await fetchCasProfile(cagrAccessToken);
  const idufscKey = await idufscKeyFor(profile.id);
  const existing = await lookup(idufscKey);
  if (!existing) {
    // Para descobrir os atributos que o CAS manda (só os nomes, sem valores pessoais).
    console.warn('Login idUFSC sem CAGR. Atributos do perfil:', profile.attributeNames);
  }
  return {
    enrollmentNumber: existing ?? `${IDUFSC_ACCOUNT_PREFIX}${idufscKey}`,
    fullName: profile.fullName || 'Estudante UFSC',
    nameIsFallback: true,
    idufscKey,
    semester: null,
    subjects: [],
    cagrLinked: false,
    campus: null,
  };
}

/**
 * Aluno + grade do CAGR com o token do próprio aluno. Se o CAGR não reconhece a pessoa
 * (pós-graduação, por exemplo), cai no perfil do CAS e a grade fica manual. Falha do
 * CAGR (5xx, rede) continua sendo erro. O perfil do CAS também é lido no caminho normal
 * para guardar a chave idUFSC: é ela que impede uma segunda conta se o CAGR responder
 * errado para um aluno de graduação.
 */
async function fetchCagrStudent(
  cagrAccessToken: string,
  lookup: IdUfscLookup
): Promise<FetchedStudent> {
  const authHeaders = { Authorization: `Bearer ${cagrAccessToken}` };
  const [infoRes, gridRes, profileResult] = await Promise.all([
    fetch(`${CAGR_API_URL}getInformacaoAluno`, { headers: authHeaders }),
    fetch(`${CAGR_API_URL}getGradeHorarioAluno`, { headers: authHeaders }),
    // Melhor esforço: sem o perfil o login do CAGR segue, só não grava a chave.
    // Timeout curto para o CAS lento não segurar o login inteiro quando o CAGR já respondeu.
    fetchCasProfile(cagrAccessToken, 4_000)
      .then((profile) => idufscKeyFor(profile.id))
      .catch((error: unknown) => {
        console.warn('Perfil do CAS indisponível no login do CAGR:', String(error));
        return undefined;
      }),
  ]);

  if (infoRes.status >= 500) {
    throw new Error(`Falha ao consultar dados do aluno no CAGR (${infoRes.status}).`);
  }
  // 401/403, 404 ou uma página de login no lugar do JSON: o perfil do CAS desempata
  // entre token vencido (erro) e idUFSC sem graduação.
  const infoData = infoRes.ok
    ? ((await infoRes.json().catch(() => null)) as Record<string, unknown> | null)
    : null;

  const enrollmentNumber = String(infoData?.matricula ?? infoData?.enrollmentNumber ?? '').trim();
  const fullName = String(infoData?.nome ?? infoData?.name ?? '').trim();
  if (!infoData || !enrollmentNumber || !fullName) {
    if (infoData) {
      console.warn('CAGR getInformacaoAluno sem matrícula ou nome. Campos:', Object.keys(infoData));
    }
    return fetchIdUfscAccount(cagrAccessToken, lookup);
  }

  const { course, courseCode } = parseCagrCourse(infoData);
  if (!course) {
    // Ajuda a descobrir o nome real do campo de curso no payload do CAGR (sem valores pessoais).
    console.warn('CAGR getInformacaoAluno sem curso reconhecido. Campos:', Object.keys(infoData));
  }

  let semester: number | null = null;
  let subjects: ParsedSubject[] = [];
  if (gridRes.ok) {
    const grid = (await gridRes.json().catch(() => null)) as RawCAGRResponse | null;
    if (grid) {
      const parsed = parseCAGRSubjects(grid);
      semester = parsed.semester;
      subjects = parsed.subjects;
    }
  }

  const courseCenter =
    typeof infoData.codigoCentro === 'string' ? infoData.codigoCentro.trim() : undefined;
  const campus = inferHomeCampus(courseCenter, subjects);

  return {
    enrollmentNumber,
    fullName,
    course,
    courseCode,
    semester,
    subjects,
    cagrLinked: true,
    campus,
    idufscKey: profileResult,
  };
}

/** Cada matéria leva o campus onde tem aula (pode ser outro que o do curso). */
const toEnrollmentRows = (subjects: ParsedSubject[]) =>
  subjects.map((s) => ({
    code: s.code,
    name: s.name,
    classGroup: s.classGroup,
    campus: campusFromSchedule([s]) ?? undefined,
  }));

export const exchangeCagrCode = action({
  args: {
    code: v.string(),
    redirectUri: v.string(),
    /** PKCE: o app manda o verifier do pedido; o CAS confere se suportar. */
    codeVerifier: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<AuthExchangeResult> => {
    const clientId = process.env.CAGR_CLIENT_ID;
    const clientSecret = process.env.CAGR_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      throw new Error('CAGR_CLIENT_ID e CAGR_CLIENT_SECRET devem estar configurados no Convex.');
    }
    if (!OAUTH_CODE.test(args.code)) throw new Error('Código OAuth inválido.');
    if (args.codeVerifier !== undefined && !PKCE_VERIFIER.test(args.codeVerifier)) {
      throw new Error('code_verifier inválido.');
    }
    assertAllowedRedirect(args.redirectUri);
    // Freio global no CAS (sem IP, e o campus fica atrás de NAT), cobrado só pelas trocas
    // recusadas: a ficha reservada volta quando o CAS aceita o código.
    const { failedShard } = await ctx.runMutation(internal.authInternal.gateCagrExchange, {});

    const tokenParams = new URLSearchParams({
      grant_type: 'authorization_code',
      code: args.code,
      client_id: clientId,
      redirect_uri: args.redirectUri,
      client_secret: clientSecret,
      ...(args.codeVerifier ? { code_verifier: args.codeVerifier } : {}),
    });

    const tokenRes = await fetch(`${UFSC_CAS}/oauth2.0/accessToken?${tokenParams.toString()}`);
    // 5xx também gasta a ficha: não sabemos como o CAS responde a código forjado.
    if (!tokenRes.ok) {
      throw new Error(`Falha ao trocar código OAuth no CAS UFSC (${tokenRes.status}).`);
    }

    const tokenJson = (await tokenRes.json().catch(() => ({}))) as { access_token?: string };
    const cagrAccessToken = tokenJson.access_token;
    if (!cagrAccessToken) {
      throw new Error('CAS UFSC não retornou access_token.');
    }
    await ctx.runMutation(internal.authInternal.refundCagrExchange, { failedShard });

    const {
      enrollmentNumber,
      fullName,
      course,
      courseCode,
      semester,
      subjects,
      cagrLinked,
      campus,
      idufscKey,
      nameIsFallback,
    } = await fetchCagrStudent(cagrAccessToken, (key) =>
      ctx.runQuery(internal.authInternal.findEnrollmentByIdufscKey, { idufscKey: key })
    );

    const upserted = await ctx.runMutation(internal.authInternal.upsertUserFromAuth, {
      enrollmentNumber,
      fullName,
      course,
      courseCode,
      campus: campus ?? undefined,
      idufscKey,
      keepExistingName: nameIsFallback,
    });

    if (semester !== null && subjects.length > 0) {
      await ctx.runMutation(internal.authInternal.replaceEnrollmentsForSemester, {
        userId: upserted.userId,
        semester,
        campus: upserted.campus,
        subjects: toEnrollmentRows(subjects),
      });
    }

    const refreshToken = generateRefreshToken();
    const sessionId = await ctx.runMutation(internal.authInternal.createSession, {
      userId: upserted.userId,
      refreshTokenHash: await sha256Hex(refreshToken),
      expiresAt: Date.now() + REFRESH_TTL_MS,
    });

    const { jwt, expiresAt } = await signAccessJwt(upserted.userId, sessionId);

    return {
      jwt,
      refreshToken,
      expiresAt,
      cagrAccessToken,
      cagrLinked,
      user: {
        id: enrollmentNumber,
        convexUserId: upserted.userId,
        name: fullName,
        displayName: upserted.displayName,
        enrollmentNumber,
        isNewUser: upserted.isNewUser,
        profileCompleted: upserted.profileCompleted,
        campus: upserted.campus,
      },
      semester,
      subjects,
    };
  },
});

/**
 * Login restrito para revisão da App Store / Google Play (ou dev local quando
 * `ALLOW_DEV_LOGIN=true`), garantindo uma sessão Convex JWT real sem expor modo
 * visitante ao usuário final.
 */
export const loginDemoReviewer = action({
  args: {
    reviewCode: v.string(),
  },
  handler: async (ctx, args): Promise<AuthExchangeResult> => {
    const expectedCode = process.env.APP_STORE_REVIEW_CODE;
    const allowDev = process.env.ALLOW_DEV_LOGIN === 'true';
    const isDevQuickLogin = allowDev && args.reviewCode === 'dev';

    // Só cobra o balde quando erra, senão um script com códigos errados tranca a revisão.
    const isValid = isDevQuickLogin || (!!expectedCode && safeEqual(args.reviewCode, expectedCode));

    if (!isValid) {
      await ctx.runMutation(internal.authInternal.consumeAuthRateLimit, { name: 'reviewerLogin' });
      throw new Error('Código de revisão inválido.');
    }
    // Código curto é adivinhável: aí o acerto também respeita o balde.
    if (!isDevQuickLogin && expectedCode && expectedCode.length < STRONG_REVIEW_CODE_LENGTH) {
      console.warn('APP_STORE_REVIEW_CODE curto: use 16+ caracteres aleatórios.');
      await ctx.runMutation(internal.authInternal.checkAuthRateLimit, { name: 'reviewerLogin' });
    }

    // Não é formato de matrícula, então nunca colide com um aluno real.
    const enrollmentNumber = 'demo-reviewer';
    const fullName = 'Revisor Nossa UFSC';
    // Semestre corrente (YYYYN), para cair no calendário acadêmico oficial do período.
    // Fixo num semestre futuro, não havia calendário e o app voltava ao modo manual.
    const now = new Date();
    const semester = now.getUTCFullYear() * 10 + (now.getUTCMonth() <= 5 ? 1 : 2);

    const upserted = await ctx.runMutation(internal.authInternal.upsertUserFromAuth, {
      enrollmentNumber,
      fullName,
      course: 'Ciência da Computação',
      courseCode: '208',
      campus: DEFAULT_CAMPUS,
      isReviewerDemo: true,
    });

    // Salas num semestre fictício: quem tem o código de revisão não entra nas turmas reais.
    await ctx.runMutation(internal.authInternal.replaceEnrollmentsForSemester, {
      userId: upserted.userId,
      semester: DEMO_ROOM_SEMESTER,
      campus: upserted.campus,
      subjects: toEnrollmentRows(DEMO_REVIEWER_SUBJECTS),
    });

    const refreshToken = generateRefreshToken();
    const sessionId = await ctx.runMutation(internal.authInternal.createSession, {
      userId: upserted.userId,
      refreshTokenHash: await sha256Hex(refreshToken),
      expiresAt: Date.now() + REFRESH_TTL_MS,
    });

    const { jwt, expiresAt } = await signAccessJwt(upserted.userId, sessionId);

    return {
      jwt,
      refreshToken,
      expiresAt,
      cagrAccessToken: null,
      cagrLinked: true,
      user: {
        id: enrollmentNumber,
        convexUserId: upserted.userId,
        name: fullName,
        displayName: upserted.displayName,
        enrollmentNumber,
        isNewUser: upserted.isNewUser,
        profileCompleted: upserted.profileCompleted,
        campus: upserted.campus,
      },
      semester,
      subjects: DEMO_REVIEWER_SUBJECTS,
    };
  },
});

/**
 * Recarrega a grade do CAGR (ajustes > recarregar matérias) e atualiza as matrículas.
 * O servidor consulta o CAGR com o token do aluno e confere que a matrícula é a da
 * conta logada: as salas de matéria dependem disso, então o app nunca manda a lista.
 */
export const syncEnrollmentsFromCagr = action({
  args: { cagrAccessToken: v.string() },
  handler: async (
    ctx,
    args
  ): Promise<{
    semester: number | null;
    subjects: ParsedSubject[];
    cagrLinked: boolean;
    campus: Campus;
  }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error('UNAUTHENTICATED');
    const userId = identity.subject as Id<'users'>;

    const user = await ctx.runQuery(internal.authInternal.getUserForCagrSync, {
      userId,
      sessionId: typeof identity.sid === 'string' ? identity.sid : '',
    });
    if (!user) throw new Error('UNAUTHENTICATED');

    await ctx.runMutation(internal.authInternal.consumeAuthRateLimit, {
      name: 'enrollmentSync',
      key: userId,
    });

    const student = await fetchCagrStudent(args.cagrAccessToken, (key) =>
      ctx.runQuery(internal.authInternal.findEnrollmentByIdufscKey, { idufscKey: key })
    );
    if (student.enrollmentNumber !== user.enrollmentNumber) {
      throw new ConvexError({ code: 'CAGR_ACCOUNT_MISMATCH' });
    }

    // Mudança de curso ou transferência de campus aparece aqui também, sem novo login.
    const campus =
      student.campus && student.campus !== user.campus
        ? await ctx.runMutation(internal.authInternal.setHomeCampus, {
            userId,
            campus: student.campus,
          })
        : (user.campus ?? DEFAULT_CAMPUS);

    if (student.semester !== null && student.subjects.length > 0) {
      await ctx.runMutation(internal.authInternal.replaceEnrollmentsForSemester, {
        userId,
        semester: student.semester,
        campus,
        subjects: toEnrollmentRows(student.subjects),
      });
    }
    return {
      semester: student.semester,
      subjects: student.subjects,
      cagrLinked: student.cagrLinked,
      campus,
    };
  },
});

const MAX_REFRESH_TOKEN_LEN = 256;

export const refreshSession = action({
  args: { refreshToken: v.string() },
  handler: async (ctx, args): Promise<{ jwt: string; refreshToken: string; expiresAt: number }> => {
    if (!args.refreshToken || args.refreshToken.length > MAX_REFRESH_TOKEN_LEN) {
      throw new ConvexError({ code: 'SESSION_EXPIRED' });
    }
    await ctx.runMutation(internal.authInternal.consumeAuthRateLimit, {
      name: 'refreshSession',
    });

    const nextRefreshToken = generateRefreshToken();
    const rotated = await ctx.runMutation(internal.authInternal.rotateSessionByHash, {
      refreshTokenHash: await sha256Hex(args.refreshToken),
      nextRefreshTokenHash: await sha256Hex(nextRefreshToken),
      nextExpiresAt: Date.now() + REFRESH_TTL_MS,
    });

    // ConvexError: em produção `Error` vira "Server Error", e o app precisa do código.
    if (!rotated) throw new ConvexError({ code: 'SESSION_EXPIRED' });

    const { jwt, expiresAt } = await signAccessJwt(rotated.userId, rotated.sessionId);
    return { jwt, refreshToken: nextRefreshToken, expiresAt };
  },
});

export const logout = action({
  args: { refreshToken: v.string() },
  handler: async (ctx, args) => {
    if (!args.refreshToken || args.refreshToken.length > MAX_REFRESH_TOKEN_LEN) return;
    await ctx.runMutation(internal.authInternal.consumeAuthRateLimit, {
      name: 'logout',
    });
    await ctx.runMutation(internal.authInternal.revokeSessionByHash, {
      refreshTokenHash: await sha256Hex(args.refreshToken),
    });
  },
});

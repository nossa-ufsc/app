import { PASSING_GRADE } from '../utils/grade-simulator';

/**
 * Nomes que o parser grava quando o Moodle não dá um. Ficam em pt-BR nos dados
 * salvos e são traduzidos na hora de mostrar (`utils/display-names`).
 */
export const MOODLE_FALLBACK_NAMES = {
  group: 'Grupo',
  rootGroup: 'Avaliações',
  section: 'Geral',
} as const;
const groupFallback = () => MOODLE_FALLBACK_NAMES.group;

const MOODLE_BASE_URL = 'https://presencial.moodle.ufsc.br';
const MOODLE_REST_URL = `${MOODLE_BASE_URL}/webservice/rest/server.php`;

export const MOODLE_URLS = {
  base: MOODLE_BASE_URL,
  login: `${MOODLE_BASE_URL}/login/index.php`,
  manageToken: `${MOODLE_BASE_URL}/user/managetoken.php`,
  rest: MOODLE_REST_URL,
} as const;

export class MoodleApiError extends Error {
  errorcode?: string;
  constructor(wsfunction: string, message: string, errorcode?: string) {
    super(`${wsfunction}: ${errorcode ? `${errorcode} ` : ''}${message}`);
    this.name = 'MoodleApiError';
    this.errorcode = errorcode;
  }
}

export const isInvalidTokenError = (error: unknown): boolean =>
  error instanceof MoodleApiError &&
  (error.errorcode === 'invalidtoken' || error.errorcode === 'expiredtoken');

export async function moodleWs<T = unknown>(
  token: string,
  wsfunction: string,
  params: Record<string, string> = {}
): Promise<T> {
  const body = new URLSearchParams({
    wstoken: token,
    wsfunction,
    moodlewsrestformat: 'json',
    ...params,
  });

  const res = await fetch(MOODLE_REST_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!res.ok) {
    throw new MoodleApiError(wsfunction, `HTTP ${res.status}`);
  }

  const json = await res.json();
  if (json && typeof json === 'object' && 'exception' in json) {
    throw new MoodleApiError(wsfunction, json.message ?? 'Unknown error', json.errorcode);
  }
  return json as T;
}

export interface MoodleSiteInfo {
  userid: number;
  fullname: string;
  username: string;
  release?: string;
}

export interface MoodleCourse {
  id: number;
  shortname: string;
  fullname: string;
  /** Na UFSC: `turma|CAGR|GR|<curso>|<semestre>|<disciplina>|<turma>` (vazio em turma agrupada). */
  idnumber?: string;
  startdate?: number;
  enddate?: number;
  hidden?: boolean;
}

export interface MoodleOverviewGrade {
  courseid: number;
  grade: string;
  rawgrade: string | null;
}

export interface MoodleGradeItem {
  id: number;
  itemname: string | null;
  itemtype: string;
  itemmodule: string | null;
  cmid?: number;
  graderaw: number | null;
  gradeformatted: string;
  grademin: number;
  grademax: number;
  weightformatted?: string;
  percentageformatted?: string;
  contributionToCourseTotal?: string;
  feedback?: string;
  feedbackformat?: number;
  /** Na lista plana do Moodle: categoria do item e peso dentro dela (0..1). */
  categoryid?: number | null;
  weightraw?: number | null;
  /** Peso no curso (0..100), multiplicando o peso de cada categoria acima. null = desconhecido. */
  effectiveWeightPct?: number | null;
  /**
   * false quando o app não conseguiu o id real do item (nome repetido ou divergente). Item
   * sem id estável não recebe nota manual, porque ela não teria como seguir o item.
   */
  stableId?: boolean;
}

export interface MoodleGradeGroup {
  categoryId: string;
  name: string;
  weightFormatted: string | null;
  weightPct: number | null;
  gradeFormatted: string | null;
  gradeRaw: number | null;
  items: MoodleGradeItem[];
  /** Peso da categoria no curso (0..100). null para a raiz ou peso desconhecido. */
  effectiveWeightPct?: number | null;
}

export interface MoodleGradesReport {
  courseId?: number;
  overviewGrade: string | null;
  /** Nota crua do total do curso, na escala `0..courseGradeMax`. */
  rawGrade: string | null;
  /** Escala do total do curso (10 quase sempre; alguns professores usam 100). */
  courseGradeMax: number;
  items: MoodleGradeItem[];
  groups: MoodleGradeGroup[];
  /** true quando todas as avaliações/categorias com peso > 0 já possuem nota lançada. */
  isFinal: boolean;
  /** true se nota >= 5,75 (a UFSC arredonda pra 6,0), false abaixo disso, null se sem nota. */
  passed: boolean | null;
}

export interface MoodleAttendanceSummary {
  cmid: number;
  sessionsCompleted: number;
  sessionsTotal: number;
  pointsCompleted: number;
  pointsCompletedMax: number;
  /** Porcentagem sobre as sessões já registradas (0..100). */
  percentageCompleted: number | null;
  /** Porcentagem sobre todas as sessões planejadas (0..100). */
  percentageAll: number | null;
  maxPossiblePoints: number | null;
  maxPossibleTotal: number | null;
  /** Faltas estimadas em número de sessões/pontos perdidos já registrados. */
  missedPoints: number;
  updatedAt: number;
}

export interface MoodleCourseSection {
  id: number;
  name: string;
  modules: {
    id: number;
    modname: string;
    name: string;
    url?: string;
    instance?: number;
    contents?: {
      type: string;
      filename: string;
      fileurl?: string;
      mimetype?: string;
      filesize?: number;
      timemodified?: number;
    }[];
  }[];
}

export interface MoodleForum {
  id: number;
  course: number;
  type: string;
  name: string;
  cmid?: number;
}

export interface MoodleForumDiscussion {
  id: number;
  discussion: number;
  name: string;
  subject: string;
  message: string;
  userfullname: string;
  timemodified: number;
  created: number;
  pinned?: boolean;
}

export interface MoodleAnnouncement {
  id: number;
  title: string;
  body: string;
  author: string;
  postedAt: number;
  pinned?: boolean;
}

export interface MoodleAssignment {
  id: number;
  cmid: number;
  course: number;
  name: string;
  duedate: number;
  cutoffdate?: number;
  intro?: string;
}

export interface MoodleSubmissionStatus {
  status: 'submitted' | 'draft' | 'new' | 'unknown';
  gradingStatus?: string;
}

export interface MoodleActivity {
  /** Chave determinística para dedup (`moodle:<courseId>:<kind>:<id>`). */
  externalId: string;
  courseId: number;
  cmid?: number;
  assignmentId?: number;
  title: string;
  description?: string;
  type: 'exam' | 'assignment' | 'task';
  /** Epoch ms. */
  dueDate: number;
  url?: string;
  status: 'submitted' | 'pending' | 'overdue';
}

export interface MoodleMaterialItem {
  id: string;
  name: string;
  kind: 'file' | 'url' | 'page';
  url: string;
  mimeType?: string;
  sizeBytes?: number;
}

export interface MoodleMaterialTopic {
  sectionId: number;
  title: string;
  items: MoodleMaterialItem[];
}

export interface MoodleActionEvent {
  id: number;
  name: string;
  description?: string;
  modulename?: string;
  instance?: number;
  timestart: number;
  timeduration?: number;
  url?: string;
  course?: {
    id: number;
    fullname: string;
    shortname: string;
  };
}

export const getMoodleSiteInfo = (token: string) =>
  moodleWs<MoodleSiteInfo>(token, 'core_webservice_get_site_info');

export const getMoodleCourses = (token: string, userId: number) =>
  moodleWs<MoodleCourse[]>(token, 'core_enrol_get_users_courses', {
    userid: String(userId),
  });

/** Grupos do aluno num curso (turma agrupada: `EGC5018-08304 (20252)`). */
export const getMoodleCourseUserGroups = async (
  token: string,
  courseId: number,
  userId: number
): Promise<{ name: string; idnumber?: string }[]> => {
  const res = await moodleWs<{ groups?: { name: string; idnumber?: string }[] }>(
    token,
    'core_group_get_course_user_groups',
    { courseid: String(courseId), userid: String(userId) }
  );
  return (res.groups ?? []).map((g) => ({ name: g.name, idnumber: g.idnumber }));
};

/**
 * Código do curso do aluno no CAGR ("238"), que a UFSC sincroniza para o perfil do
 * Moodle (campo personalizado `curso`). null se o perfil não trouxer.
 */
export const getMoodleUserCourseCode = async (
  token: string,
  userId: number
): Promise<string | null> => {
  const users = await moodleWs<{ customfields?: { shortname: string; value: string }[] }[]>(
    token,
    'core_user_get_users_by_field',
    { field: 'id', 'values[0]': String(userId) }
  );
  const value = users[0]?.customfields?.find((f) => f.shortname === 'curso')?.value?.trim();
  return value || null;
};

export const getMoodleOverviewGrades = async (
  token: string,
  userId: number
): Promise<MoodleOverviewGrade[]> => {
  const res = await moodleWs<{ grades?: MoodleOverviewGrade[] }>(
    token,
    'gradereport_overview_get_course_grades',
    { userid: String(userId) }
  );
  return (res.grades ?? []).map((g) => ({
    ...g,
    grade: stripHtml(g.grade ?? ''),
  }));
};

export const getMoodleCourseGradeItems = async (
  token: string,
  courseId: number,
  userId: number
): Promise<MoodleGradeItem[]> => {
  const res = await moodleWs<{
    usergrades?: { gradeitems?: MoodleGradeItem[] }[];
  }>(token, 'gradereport_user_get_grade_items', {
    courseid: String(courseId),
    userid: String(userId),
  });
  return (res.usergrades?.[0]?.gradeitems ?? []).map((item) => ({
    ...item,
    itemname: item.itemname ? stripHtml(item.itemname) : item.itemname,
    gradeformatted: stripHtml(item.gradeformatted ?? ''),
    weightformatted: item.weightformatted ? stripHtml(item.weightformatted) : item.weightformatted,
    percentageformatted: item.percentageformatted
      ? stripHtml(item.percentageformatted)
      : item.percentageformatted,
    feedback: item.feedback ? stripHtml(item.feedback) : item.feedback,
  }));
};

export interface MoodleGradesTableRow {
  itemname?: { class?: string; colspan?: number; content?: string; id?: string };
  weight?: { class?: string; content?: string };
  grade?: { class?: string; content?: string };
  range?: { class?: string; content?: string };
  percentage?: { class?: string; content?: string };
  feedback?: { class?: string; content?: string };
  contributiontocoursetotal?: { class?: string; content?: string };
  parentcategories?: number[];
}

const parseWeightPct = (raw?: string | null): number | null => {
  if (!raw || raw === '-') return null;
  const num = Number.parseFloat(raw.replace('%', '').replace(/\s+/g, '').replace(',', '.'));
  return Number.isFinite(num) ? num : null;
};

const cleanGradeValue = (raw?: string | null): string | null => {
  if (!raw) return null;
  const clean = stripHtml(raw).trim();
  return clean && clean !== '-' ? clean : null;
};

const parseRangeMax = (raw?: string | null): number => {
  if (!raw) return 10;
  const clean = stripHtml(raw);
  const parts = clean.split(/[–-]/).map((p) => parsePtNumber(p));
  return parts[1] ?? 10;
};

/**
 * Busca a estrutura hierárquica completa de notas (categorias/grupos + pesos reais +
 * subtotais + contribuição para o total do curso) via `gradereport_user_get_grades_table`,
 * enriquecida com `gradereport_user_get_grade_items`.
 */
export const getMoodleGradesReport = async (
  token: string,
  courseId: number,
  userId: number
): Promise<MoodleGradesReport> => {
  const [tableRes, flatItems] = await Promise.all([
    moodleWs<{ tables?: { tabledata?: MoodleGradesTableRow[] }[] }>(
      token,
      'gradereport_user_get_grades_table',
      { courseid: String(courseId), userid: String(userId) }
    ).catch(() => null),
    getMoodleCourseGradeItems(token, courseId, userId).catch(() => null),
  ]);
  // Sem nenhuma das duas respostas não dá pra saber se a matéria ficou vazia ou se a rede
  // caiu. Quem chama mantém o que já tinha (e as notas manuais ficam intactas).
  if (!tableRes && !flatItems) throw new Error('moodle_grades_unavailable');
  return parseMoodleGradesReport(tableRes?.tables?.[0]?.tabledata ?? [], flatItems ?? [], courseId);
};

/** "row_123_456", "row_ig123_456" → 123. É o id do item de nota na tabela do Moodle. */
const rowItemId = (rawId: string): number | null => {
  const match = rawId.match(/^row_[a-z]*(\d+)_/i);
  return match ? Number(match[1]) : null;
};

/**
 * Monta o relatório de notas a partir da tabela (`gradereport_user_get_grades_table`,
 * que traz a hierarquia e os pesos) e da lista plana (`gradereport_user_get_grade_items`,
 * que traz id, nota crua e escala). Função pura, testada em `scripts/grades.test.ts`.
 */
export const parseMoodleGradesReport = (
  rows: MoodleGradesTableRow[],
  flatItems: MoodleGradeItem[],
  courseId?: number
): MoodleGradesReport => {
  const courseTotalItem = flatItems.find((i) => i.itemtype === 'course');
  const flatLeaves = flatItems.filter(
    (i) => i.itemtype !== 'course' && i.itemtype !== 'category' && Boolean(i.itemname)
  );
  const flatById = new Map(flatLeaves.map((i) => [i.id, i]));
  const flatNameCount = new Map<string, number>();
  for (const f of flatLeaves) {
    const key = (f.itemname ?? '').toLowerCase();
    flatNameCount.set(key, (flatNameCount.get(key) ?? 0) + 1);
  }
  const usedFlatIds = new Set<number>();

  // Categorias de todos os níveis, inclusive as que só têm subcategorias.
  const categories = new Map<
    string,
    { name: string; parentId: string | null; weightPct: number | null }
  >();
  const groupsMap = new Map<string, MoodleGradeGroup>();
  const groupOrder: string[] = [];
  const itemParents = new Map<MoodleGradeItem, string[]>();
  let rootCategoryId: string | null = null;
  let courseGradeFromTable: string | null = null;
  let courseRangeFromTable: number | null = null;

  const ensureCategory = (catId: string) => {
    let cat = categories.get(catId);
    if (!cat) {
      cat = { name: groupFallback(), parentId: null, weightPct: null };
      categories.set(catId, cat);
    }
    return cat;
  };

  const ensureGroup = (catId: string, name: string): MoodleGradeGroup => {
    let group = groupsMap.get(catId);
    if (!group) {
      group = {
        categoryId: catId,
        name,
        weightFormatted: null,
        weightPct: null,
        gradeFormatted: null,
        gradeRaw: null,
        items: [],
      };
      groupsMap.set(catId, group);
      groupOrder.push(catId);
    }
    return group;
  };

  let syntheticId = -1;
  for (const row of rows) {
    const itemClass = row.itemname?.class ?? '';
    const rowId = row.itemname?.id ?? '';
    const rawContent = row.itemname?.content ? stripHtml(row.itemname.content) : '';
    const parents = (row.parentcategories ?? []).map(String);

    const catMatch = rowId.match(/^cat_(\d+)_/);
    const isTotalRow = itemClass.includes('baggt') || itemClass.includes('courseitem');

    // Cabeçalho de categoria.
    if (catMatch && !isTotalRow) {
      const catId = catMatch[1];
      if (!rootCategoryId && parents.length === 0) {
        rootCategoryId = catId;
      } else {
        const cat = ensureCategory(catId);
        cat.name = rawContent || groupFallback();
        if (parents.length > 0) cat.parentId = parents[parents.length - 1];
      }
      continue;
    }

    // Total do curso.
    if (itemClass.includes('courseitem') || (isTotalRow && parents.length === 0)) {
      courseGradeFromTable = cleanGradeValue(row.grade?.content);
      if (row.range?.content) courseRangeFromTable = parseRangeMax(row.range.content);
      continue;
    }

    // Total de categoria: peso dela dentro da categoria pai e o subtotal.
    if (isTotalRow && parents.length > 0) {
      const catId = parents[parents.length - 1];
      const cat = ensureCategory(catId);
      if (parents.length > 1) cat.parentId = parents[parents.length - 2];
      if (cat.name === groupFallback()) {
        const fromTotal = rawContent.replace(/^Total\s*(da categoria|de)?\s*/i, '').trim();
        if (fromTotal) cat.name = fromTotal;
      }
      const w = cleanGradeValue(row.weight?.content);
      if (w) cat.weightPct = parseWeightPct(w);
      if (catId !== rootCategoryId) {
        const group = ensureGroup(catId, cat.name);
        group.name = cat.name;
        const g = cleanGradeValue(row.grade?.content);
        if (w) {
          group.weightFormatted = w;
          group.weightPct = cat.weightPct;
        }
        if (g) {
          group.gradeFormatted = g;
          group.gradeRaw = parsePtNumber(g);
        }
      }
      continue;
    }

    // Avaliação.
    if (rawContent && (itemClass.includes('item') || row.grade)) {
      const gradeFormatted = cleanGradeValue(row.grade?.content) ?? '-';
      const gradeRaw = gradeFormatted !== '-' ? parsePtNumber(gradeFormatted) : null;
      const weightFormatted = cleanGradeValue(row.weight?.content) ?? undefined;

      // Casa com a lista plana pelo id da linha; pelo nome só quando ele é único.
      const parsedId = rowItemId(rowId);
      let matchedFlat = parsedId !== null ? flatById.get(parsedId) : undefined;
      if (!matchedFlat) {
        const key = rawContent.toLowerCase();
        if (flatNameCount.get(key) === 1) {
          matchedFlat = flatLeaves.find(
            (f) => (f.itemname ?? '').toLowerCase() === key && !usedFlatIds.has(f.id)
          );
        }
      }
      if (matchedFlat) usedFlatIds.add(matchedFlat.id);
      const id = matchedFlat?.id ?? parsedId;

      const item: MoodleGradeItem = {
        id: id ?? syntheticId--,
        stableId: id !== null && id !== undefined,
        itemname: rawContent,
        itemtype: matchedFlat?.itemtype ?? 'mod',
        itemmodule: matchedFlat?.itemmodule ?? null,
        cmid: matchedFlat?.cmid,
        graderaw: matchedFlat ? (matchedFlat.graderaw ?? null) : gradeRaw,
        gradeformatted: gradeFormatted,
        grademin: matchedFlat?.grademin ?? 0,
        grademax: matchedFlat?.grademax ?? parseRangeMax(row.range?.content),
        weightformatted: weightFormatted ?? matchedFlat?.weightformatted,
        percentageformatted: cleanGradeValue(row.percentage?.content) ?? undefined,
        contributionToCourseTotal:
          cleanGradeValue(row.contributiontocoursetotal?.content) ?? undefined,
        feedback: cleanGradeValue(row.feedback?.content) ?? undefined,
      };

      const nonRootParents = parents.filter((pid) => pid !== rootCategoryId);
      itemParents.set(item, nonRootParents);
      const targetCatId =
        nonRootParents.length > 0 ? nonRootParents[nonRootParents.length - 1] : 'root';
      const targetName =
        targetCatId === 'root'
          ? MOODLE_FALLBACK_NAMES.rootGroup
          : (categories.get(targetCatId)?.name ?? groupFallback());
      ensureGroup(targetCatId, targetName).items.push(item);
    }
  }

  // Peso no curso = peso no pai × peso de cada categoria acima, até a raiz.
  const categoryShare = (catId: string): number | null => {
    let share = 1;
    let current: string | null = catId;
    const seen = new Set<string>();
    while (current && current !== rootCategoryId && !seen.has(current)) {
      seen.add(current);
      const cat = categories.get(current);
      if (!cat || cat.weightPct === null) return null;
      share *= cat.weightPct / 100;
      current = cat.parentId;
    }
    return share;
  };

  const groups = groupOrder.map((id) => groupsMap.get(id)!).filter((g) => g.items.length > 0);
  for (const group of groups) {
    if (group.categoryId === 'root') {
      group.effectiveWeightPct = null;
      continue;
    }
    const share = categoryShare(group.categoryId);
    group.effectiveWeightPct = share === null ? null : share * 100;
    group.name = categories.get(group.categoryId)?.name ?? group.name;
  }

  const tableLeaves = groups.flatMap((g) => g.items);
  for (const item of tableLeaves) {
    const own = parseWeightPct(item.weightformatted);
    const parents = itemParents.get(item) ?? [];
    const share = parents.length > 0 ? categoryShare(parents[parents.length - 1]) : 1;
    // Categoria com peso 0 (recuperação, bônus): tudo dentro dela pesa 0, mesmo sem peso próprio.
    item.effectiveWeightPct = share === 0 ? 0 : own === null || share === null ? null : own * share;
  }

  // Tabela indisponível: usa a lista plana. Sem subcategorias, o peso de cada item já é o
  // peso no curso; com elas não dá pra saber a hierarquia, e o simulador usa pesos iguais.
  const hasSubcategories = flatItems.some((i) => i.itemtype === 'category');
  const items =
    tableLeaves.length > 0
      ? tableLeaves
      : flatLeaves.map((f) => ({
          ...f,
          stableId: true,
          effectiveWeightPct: hasSubcategories ? null : parseWeightPct(f.weightformatted),
        }));

  const courseGradeMax =
    courseTotalItem && courseTotalItem.grademax > 0
      ? courseTotalItem.grademax
      : courseRangeFromTable && courseRangeFromTable > 0
        ? courseRangeFromTable
        : 10;
  const overviewGrade =
    courseGradeFromTable ??
    (courseTotalItem?.gradeformatted && courseTotalItem.gradeformatted !== '-'
      ? courseTotalItem.gradeformatted
      : null);
  const rawNum = courseTotalItem?.graderaw ?? (overviewGrade ? parsePtNumber(overviewGrade) : null);
  const raw10 = rawNum !== null ? (rawNum / courseGradeMax) * 10 : null;

  // "Fechada" quando há média geral e toda avaliação que pesa já tem nota. Peso
  // desconhecido conta como peso; peso zero (bônus, recuperação) não.
  const weightedLeaves = items.filter((item) => {
    const w = item.effectiveWeightPct ?? parseWeightPct(item.weightformatted);
    return w === null || w === undefined || w > 0;
  });
  const isFinal =
    Boolean(overviewGrade) &&
    weightedLeaves.length > 0 &&
    weightedLeaves.every((item) => item.graderaw !== null && item.graderaw !== undefined);

  return {
    courseId,
    overviewGrade,
    rawGrade: rawNum !== null ? String(rawNum) : null,
    courseGradeMax,
    items,
    groups,
    isFinal,
    passed: raw10 !== null ? raw10 >= PASSING_GRADE : null,
  };
};

export const getMoodleCourseContents = (token: string, courseId: number) =>
  moodleWs<MoodleCourseSection[]>(token, 'core_course_get_contents', {
    courseid: String(courseId),
  });

export const getMoodleActionEvents = async (
  token: string,
  fromTimestampSec: number,
  limit = 50
): Promise<MoodleActionEvent[]> => {
  const res = await moodleWs<{ events?: MoodleActionEvent[] }>(
    token,
    'core_calendar_get_action_events_by_timesort',
    {
      timesortfrom: String(fromTimestampSec),
      limitnum: String(limit),
    }
  );
  return res.events ?? [];
};

const stripHtml = (html: string) =>
  html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h\d)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    // Faixa de nota vem como "0,00&ndash;10,00".
    .replace(/&ndash;|&#8211;|&mdash;|&#8212;/g, '–')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();

const parsePtNumber = (raw: string | undefined): number | null => {
  if (!raw) return null;
  const cleaned = raw.replace(/%/g, '').replace(/\s+/g, '').replace(',', '.');
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? num : null;
};

const extractAfterKey = (text: string, key: string): string | undefined => {
  const regex = new RegExp(
    `plugin\\.mod_attendance\\.${key}'\\s*\\|\\s*translate\\s*\\}\\}\\s*([^\\n{]+)`,
    'i'
  );
  return text.match(regex)?.[1]?.trim();
};

const parseFraction = (raw: string | undefined): [number | null, number | null] => {
  if (!raw) return [null, null];
  const parts = raw.split('/').map((p) => parsePtNumber(p));
  return [parts[0] ?? null, parts[1] ?? null];
};

/**
 * Busca o resumo de presença do plugin `mod_attendance` via `tool_mobile_get_content`.
 * Passa apenas `cmid` e `courseid` (outros argumentos registram presença).
 */
export const getMoodleAttendanceSummary = async (
  token: string,
  courseId: number,
  cmid: number
): Promise<MoodleAttendanceSummary | null> => {
  const content = await moodleWs<{ templates?: { html?: string }[] }>(
    token,
    'tool_mobile_get_content',
    {
      component: 'mod_attendance',
      method: 'mobile_view_activity',
      'args[0][name]': 'cmid',
      'args[0][value]': String(cmid),
      'args[1][name]': 'courseid',
      'args[1][value]': String(courseId),
    }
  );

  const html = content?.templates?.[0]?.html ?? '';
  if (!html) return null;

  const text = stripHtml(html);
  const sessionsCompleted = parsePtNumber(extractAfterKey(text, 'sessionscompleted')) ?? 0;
  const sessionsTotal = parsePtNumber(extractAfterKey(text, 'sessionstotal')) ?? 0;
  const [pointsCompleted, pointsCompletedMax] = parseFraction(
    extractAfterKey(text, 'pointssessionscompleted')
  );
  const percentageCompleted = parsePtNumber(extractAfterKey(text, 'percentagesessionscompleted'));
  const percentageAll = parsePtNumber(extractAfterKey(text, 'percentageallsessions'));
  const [maxPossiblePoints, maxPossibleTotal] = parseFraction(
    extractAfterKey(text, 'maxpossiblepoints')
  );

  const completedPts = pointsCompleted ?? 0;
  const completedMax = pointsCompletedMax ?? 0;
  const missedPoints = Math.max(0, completedMax - completedPts);

  return {
    cmid,
    sessionsCompleted,
    sessionsTotal,
    pointsCompleted: completedPts,
    pointsCompletedMax: completedMax,
    percentageCompleted,
    percentageAll,
    maxPossiblePoints,
    maxPossibleTotal,
    missedPoints,
    updatedAt: Date.now(),
  };
};

export const getMoodleCourseForums = (token: string, courseIds: number[]) => {
  if (courseIds.length === 0) return Promise.resolve<MoodleForum[]>([]);
  const params: Record<string, string> = {};
  courseIds.forEach((id, idx) => {
    params[`courseids[${idx}]`] = String(id);
  });
  return moodleWs<MoodleForum[]>(token, 'mod_forum_get_forums_by_courses', params);
};

export const getMoodleForumDiscussions = async (
  token: string,
  forumId: number,
  perPage = 10
): Promise<MoodleAnnouncement[]> => {
  const res = await moodleWs<{ discussions?: MoodleForumDiscussion[] }>(
    token,
    'mod_forum_get_forum_discussions',
    {
      forumid: String(forumId),
      sortorder: '1',
      page: '0',
      perpage: String(perPage),
    }
  );
  return (res.discussions ?? []).map((d) => ({
    id: d.discussion || d.id,
    title: d.subject || d.name,
    body: stripHtml(d.message ?? ''),
    author: d.userfullname,
    postedAt: (d.created || d.timemodified) * 1000,
    pinned: Boolean(d.pinned),
  }));
};

export const getMoodleAssignments = async (
  token: string,
  courseIds: number[]
): Promise<MoodleAssignment[]> => {
  if (courseIds.length === 0) return [];
  const params: Record<string, string> = {};
  courseIds.forEach((id, idx) => {
    params[`courseids[${idx}]`] = String(id);
  });
  const res = await moodleWs<{ courses?: { id: number; assignments?: MoodleAssignment[] }[] }>(
    token,
    'mod_assign_get_assignments',
    params
  );
  return (res.courses ?? []).flatMap((c) => c.assignments ?? []);
};

export const getMoodleSubmissionStatus = async (
  token: string,
  assignId: number
): Promise<MoodleSubmissionStatus> => {
  const res = await moodleWs<{
    lastattempt?: {
      submission?: { status?: string };
      gradingstatus?: string;
    };
  }>(token, 'mod_assign_get_submission_status', { assignid: String(assignId) });
  const raw = res.lastattempt?.submission?.status;
  const status = raw === 'submitted' || raw === 'draft' || raw === 'new' ? raw : 'unknown';
  return { status, gradingStatus: res.lastattempt?.gradingstatus };
};

export const getMoodleCalendarExportUrl = async (
  token: string,
  userId: number
): Promise<string | null> => {
  const res = await moodleWs<{ token?: string }>(token, 'core_calendar_get_calendar_export_token');
  if (!res?.token) return null;
  return `${MOODLE_BASE_URL}/calendar/export_execute.php?userid=${userId}&authtoken=${res.token}&preset_what=all&preset_time=recentupcoming`;
};

const stripTokenParam = (fileUrl: string): string => {
  try {
    const parsed = new URL(fileUrl);
    if (parsed.searchParams.has('token')) {
      parsed.searchParams.delete('token');
      return parsed.toString();
    }
    return fileUrl;
  } catch {
    return fileUrl;
  }
};

/**
 * Extrai materiais (arquivos PDF/slides, links e páginas) das seções de um curso.
 * URLs de `pluginfile.php` são armazenadas SEM `token`; o token é lido do SecureStore
 * sob demanda ao baixar o arquivo dentro do app (`openMoodleMaterial`).
 */
export const extractMoodleCourseMaterials = (
  sections: MoodleCourseSection[]
): MoodleMaterialTopic[] => {
  const topics: MoodleMaterialTopic[] = [];
  for (const section of sections) {
    const items: MoodleMaterialItem[] = [];
    for (const mod of section.modules ?? []) {
      if (mod.modname === 'resource' || mod.modname === 'folder') {
        for (const content of mod.contents ?? []) {
          if (content.type === 'file' && content.fileurl) {
            items.push({
              id: `${mod.id}-${content.filename}`,
              name: mod.modname === 'resource' ? mod.name : content.filename,
              kind: 'file',
              url: stripTokenParam(content.fileurl),
              mimeType: content.mimetype,
              sizeBytes: content.filesize,
            });
          }
        }
      } else if (mod.modname === 'url') {
        const targetUrl = mod.contents?.[0]?.fileurl ?? mod.url;
        if (targetUrl) {
          items.push({
            id: `${mod.id}-url`,
            name: mod.name,
            kind: 'url',
            url: targetUrl,
          });
        }
      } else if (mod.modname === 'page' && mod.url) {
        items.push({
          id: `${mod.id}-page`,
          name: mod.name,
          kind: 'page',
          url: mod.url,
        });
      }
    }
    if (items.length > 0) {
      topics.push({
        sectionId: section.id,
        title: section.name || MOODLE_FALLBACK_NAMES.section,
        items,
      });
    }
  }
  return topics;
};

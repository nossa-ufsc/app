import type { AcademicCalendar, Subject, SubjectTime } from '@/types';
import type { MoodleCourse } from '@/features/moodle/api/moodle-client';
import { parseMoodleCourseName } from '@/features/moodle/utils/match-course';
import { fromIsoDate } from '@/features/calendar/utils/academic-calendar';
import { getReadyDate } from './semester-transition';

/**
 * Motor puro da virada de semestre pelo Moodle (Bloco 2 do README desta pasta). Decide
 * QUANDO virar o semestre e COMO montar/mesclar a grade com os cursos do Moodle e o
 * catálogo de turmas, sem nunca apagar o que o aluno já tem no semestre corrente.
 *
 * Nada aqui faz rede nem mexe em store: quem chama (sync do Moodle) busca os cursos, os
 * grupos e o catálogo, chama `reconcileMoodleSemester` e aplica o resultado.
 */

/** Uma turma do catálogo (`courseCatalog.resolveBatch` / `search`). */
export interface CatalogOfferingLike {
  subjectCode: string;
  classGroup: string;
  subjectName: string;
  weeklyClassCount: number;
  professors: string[];
  schedule: Omit<SubjectTime, 'classCount'>[];
}

/** De onde veio a grade de um semestre. A do CAGR nunca é sobrescrita pelo Moodle. */
export interface ScheduleSource {
  semester: number;
  source: 'cagr' | 'moodle';
}

/** Grupo do aluno num curso (`core_group_get_course_user_groups`). */
export interface MoodleUserGroup {
  name: string;
  idnumber?: string;
}

export interface ReconcileInput {
  now: Date;
  /** Semestre da grade salva (YYYYN); null para quem nunca importou (pós, convidado). */
  currentSemester: number | null;
  subjects: Subject[];
  courses: MoodleCourse[];
  /** Calendários acadêmicos do campus do aluno (para a janela da virada). */
  calendars: AcademicCalendar[];
  scheduleSource: ScheduleSource | null;
  /**
   * Turmas do catálogo por código de disciplina, só do semestre alvo. null = catálogo
   * indisponível (rede, semestre ainda não publicado): as disciplinas entram sem horário.
   */
  catalogByCode: Record<string, CatalogOfferingLike[]> | null;
  /** Código do curso do aluno no CAGR ("238"): ordena as opções de turma agrupada. */
  userCourseCode?: string | null;
  /** Grupos do aluno por id do curso no Moodle (só os cursos agrupados precisam). */
  userGroupsByCourseId?: Record<number, MoodleUserGroup[]>;
}

export type ReconcileSkipReason =
  | 'no-courses' // nenhum curso do Moodle com semestre
  | 'older-semester' // os cursos são de semestres que já passaram
  | 'too-early' // há curso do próximo semestre, mas fora da janela segura
  | 'cagr-precedence' // a grade deste semestre veio do CAGR
  | 'up-to-date'; // nada novo a adicionar nem a completar

export type ReconcileResult =
  | { kind: 'skip'; reason: ReconcileSkipReason; targetSemester: number | null }
  | {
      kind: 'transition' | 'incremental';
      targetSemester: number;
      /** Grade completa a gravar no store. */
      subjects: Subject[];
      /** Ids das disciplinas novas. */
      added: string[];
      /** Ids das que ganharam horário do catálogo nesta rodada. */
      hydrated: string[];
      /** Ids das que esperam o aluno escolher a turma. */
      ambiguous: string[];
      /** Ids das que entraram sem horário à espera do catálogo. */
      awaitingCatalog: string[];
    };

/** Curso "de disciplina" lido do Moodle. */
interface ParsedCourse {
  course: MoodleCourse;
  code: string;
  classGroups: string[];
  semester: number;
  /** Nome da disciplina no Moodle ("Data Warehouse"), usado sem catálogo. */
  name: string;
}

/** Curso com `startdate` a até tantos dias de hoje também abre a janela da virada. */
export const COURSE_START_WINDOW_DAYS = 21;
/** Sem calendário, curso que começou há até tantos dias ainda conta como semestre corrente. */
export const COURSE_RUNNING_WINDOW_DAYS = 120;
/**
 * Aulas por semana de quem ainda não tem horário (catálogo sem a turma): a média das
 * disciplinas de 4 créditos, só para o limite de faltas não ficar zerado até o catálogo
 * completar a disciplina.
 */
export const DEFAULT_WEEKLY_CLASSES = 4;
const DAY_MS = 24 * 60 * 60 * 1000;

const upper = (value: string) => value.trim().toUpperCase();

/**
 * `idnumber` da UFSC (`turma|CAGR|GR|238|20251|EGC5017|09304`) vem antes do nome: é
 * gerado pelo sistema, enquanto o nome às vezes é editado pelo professor.
 */
export const parseCourse = (course: MoodleCourse): ParsedCourse | null => {
  const fromName =
    parseMoodleCourseName(course.fullname) ?? parseMoodleCourseName(course.shortname);
  const name = course.fullname.split(/\s-\s/).slice(1).join(' - ').trim() || course.fullname;
  const parts = (course.idnumber ?? '').split('|');
  const parsed =
    parts.length >= 7 && parts[0] === 'turma'
      ? {
          code: upper(parts[5]),
          classGroups: [upper(parts[6])],
          semester: Number(parts[4]),
        }
      : fromName && fromName.semester !== null
        ? { code: fromName.code, classGroups: fromName.classGroups, semester: fromName.semester }
        : null;
  if (
    !parsed ||
    !isRegularSemester(parsed.semester) ||
    !/^[A-Z]{3}\d{4}$/.test(parsed.code) ||
    parsed.classGroups.length === 0 ||
    !parsed.classGroups.every((group) => /^[A-Z0-9]+$/.test(group))
  ) {
    return null;
  }
  return { course, ...parsed, name };
};

/**
 * Só semestres regulares (YYYY1, YYYY2). Os especiais (YYYY3/YYYY4, cursos de férias)
 * não têm catálogo nem calendário e, se virassem o semestre, travariam o .1/.2 seguinte.
 */
const isRegularSemester = (semester: number) =>
  Number.isInteger(semester) &&
  semester >= 19001 &&
  semester <= 29992 &&
  (semester % 10 === 1 || semester % 10 === 2);

const toSemesterKey = (semester: number) => `${Math.floor(semester / 10)}.${semester % 10}`;

/**
 * Pode virar para `target`? Só com o resultado da matrícula publicado, com o semestre
 * atual encerrado, ou com um curso do semestre novo começando perto de hoje. Evita virar
 * quando um professor cria a sala do semestre seguinte com meses de antecedência.
 */
export const isTransitionWindowOpen = (
  target: number,
  current: number | null,
  targetCourses: ParsedCourse[],
  calendars: AcademicCalendar[],
  now: Date
): boolean => {
  const targetCalendar = calendars.find((c) => c.semester === toSemesterKey(target));
  if (targetCalendar && now >= getReadyDate(targetCalendar)) return true;

  const currentCalendar =
    current !== null ? calendars.find((c) => c.semester === toSemesterKey(current)) : undefined;
  if (currentCalendar) {
    const endOfLastDay = fromIsoDate(currentCalendar.endDate).getTime() + DAY_MS;
    if (now.getTime() >= endOfLastDay) return true;
  }

  // Com calendário oficial, ele manda: um professor que abre a sala do semestre seguinte
  // durante as provas não vira a grade de ninguém.
  if (targetCalendar || currentCalendar) return false;

  // Sem calendário nenhum: o curso começa daqui a pouco ou já está em andamento.
  return targetCourses.some((c) => {
    if (!c.course.startdate) return false;
    const start = c.course.startdate * 1000;
    return (
      now.getTime() >= start - COURSE_START_WINDOW_DAYS * DAY_MS &&
      now.getTime() <= start + COURSE_RUNNING_WINDOW_DAYS * DAY_MS
    );
  });
};

const sameSchedule = (a: CatalogOfferingLike, b: CatalogOfferingLike) =>
  JSON.stringify(
    [...a.schedule].sort((x, y) => x.weekDay - y.weekDay || x.startTime.localeCompare(y.startTime))
  ) ===
  JSON.stringify(
    [...b.schedule].sort((x, y) => x.weekDay - y.weekDay || x.startTime.localeCompare(y.startTime))
  );

/**
 * Turma do aluno num curso agrupado, nesta ordem:
 * 1. grupo do Moodle com o código da turma (`EGC5018-08304 (20252)`);
 * 2. todas as turmas com o mesmo horário no catálogo → tanto faz, fica a primeira;
 * 3. senão, ambígua (null): o aluno escolhe.
 *
 * O código do curso do aluno NÃO decide sozinho: no teste com uma conta real (2025.2), o
 * aluno do curso 238 estava na turma 08304, não na 08238. Ele só ordena as opções.
 */
export const resolveClassGroup = (
  parsed: ParsedCourse,
  groups: MoodleUserGroup[] | undefined,
  offerings: CatalogOfferingLike[] | null
): string | null => {
  const options = parsed.classGroups;
  if (options.length === 1) return options[0];

  const fromGroups = new Set<string>();
  for (const group of groups ?? []) {
    for (const text of [group.name, group.idnumber ?? '']) {
      // `code` já foi validado como [A-Z]{3}\d{4} em parseCourse: seguro no RegExp.
      const match = upper(text).match(new RegExp(`${parsed.code}-([A-Z0-9]+)`));
      if (match && options.includes(match[1])) fromGroups.add(match[1]);
    }
  }
  if (fromGroups.size === 1) return [...fromGroups][0];

  if (offerings) {
    const candidates = options
      .map((group) => offerings.find((o) => upper(o.classGroup) === group))
      .filter((o): o is CatalogOfferingLike => !!o);
    if (
      candidates.length === options.length &&
      candidates.every((o) => sameSchedule(o, candidates[0]))
    ) {
      return options[0];
    }
  }
  return null;
};

/** Turmas do curso do aluno primeiro (`08238` → curso 238): a mais provável no topo do picker. */
export const orderClassGroupOptions = (options: string[], userCourseCode?: string | null) => {
  const course = userCourseCode?.trim();
  if (!course) return options;
  const mine = (group: string) => group.replace(/[A-Z]+$/, '').endsWith(course);
  return [...options.filter(mine), ...options.filter((group) => !mine(group))];
};

const findOffering = (
  catalogByCode: ReconcileInput['catalogByCode'],
  code: string,
  classGroup: string
) => catalogByCode?.[code]?.find((o) => upper(o.classGroup) === classGroup) ?? null;

/** Horário, sala, professores e aulas por semana vindos do catálogo. */
const hydrateFromOffering = (subject: Subject, offering: CatalogOfferingLike): Subject => {
  const { needsCatalogHydration: _drop, ...rest } = subject;
  return {
    ...rest,
    name: offering.subjectName || subject.name,
    weeklyClassCount:
      offering.weeklyClassCount || offering.schedule.length || subject.weeklyClassCount,
    professors: offering.professors,
    schedule: offering.schedule.map((slot) => ({ ...slot })),
  };
};

/** Disciplina nova a partir de um curso do Moodle (+ catálogo quando houver a turma). */
const buildSubject = (
  parsed: ParsedCourse,
  input: ReconcileInput
): { subject: Subject; state: 'ok' | 'ambiguous' | 'awaiting-catalog' } => {
  const offerings = input.catalogByCode?.[parsed.code] ?? null;
  const classGroup = resolveClassGroup(
    parsed,
    input.userGroupsByCourseId?.[parsed.course.id],
    offerings
  );
  const base: Subject = {
    id: parsed.code,
    name: parsed.name,
    code: parsed.code,
    classGroup: classGroup ?? '',
    weeklyClassCount: DEFAULT_WEEKLY_CLASSES,
    absences: [],
    professors: [],
    schedule: [],
  };
  if (classGroup === null) {
    // Sem inventar horário: a disciplina já serve para notas, avisos e prazos.
    return {
      subject: {
        ...base,
        pendingClassGroupOptions: orderClassGroupOptions(parsed.classGroups, input.userCourseCode),
      },
      state: 'ambiguous',
    };
  }
  const offering = findOffering(input.catalogByCode, parsed.code, classGroup);
  if (offering) return { subject: hydrateFromOffering(base, offering), state: 'ok' };
  return { subject: { ...base, needsCatalogHydration: true }, state: 'awaiting-catalog' };
};

/** Escolha do aluno no picker de turma agrupada (completa com o catálogo se houver). */
export const applyClassGroupChoice = (
  subject: Subject,
  classGroup: string,
  offerings: CatalogOfferingLike[] | null
): Subject => {
  const { pendingClassGroupOptions: _drop, ...rest } = subject;
  const chosen = { ...rest, classGroup: upper(classGroup) };
  const offering = offerings?.find((o) => upper(o.classGroup) === chosen.classGroup);
  return offering
    ? hydrateFromOffering(chosen, offering)
    : { ...chosen, needsCatalogHydration: true };
};

/**
 * Completa disciplinas já salvas que esperavam o catálogo ou a escolha da turma (só as
 * que vieram do Moodle: nada que o aluno editou é tocado).
 */
const refreshExisting = (
  subject: Subject,
  parsedByCode: Map<string, ParsedCourse>,
  input: ReconcileInput
): { subject: Subject; hydrated: boolean; changed: boolean } => {
  const unchanged = { subject, hydrated: false, changed: false };
  const code = upper(subject.code);
  if (subject.pendingClassGroupOptions?.length) {
    const parsed = parsedByCode.get(code);
    if (!parsed) return unchanged;
    const offerings = input.catalogByCode?.[code] ?? null;
    const classGroup = resolveClassGroup(
      parsed,
      input.userGroupsByCourseId?.[parsed.course.id],
      offerings
    );
    if (classGroup === null) return unchanged;
    // Turma descoberta é mudança mesmo sem catálogo: o horário vem num sync seguinte.
    const chosen = applyClassGroupChoice(subject, classGroup, offerings);
    return { subject: chosen, hydrated: !chosen.needsCatalogHydration, changed: true };
  }
  // Só completa o que ainda está sem horário: se o aluno já preencheu à mão, fica o dele.
  if (subject.needsCatalogHydration && subject.schedule.length === 0) {
    const offering = findOffering(input.catalogByCode, code, upper(subject.classGroup));
    if (offering) {
      return { subject: hydrateFromOffering(subject, offering), hydrated: true, changed: true };
    }
  }
  return unchanged;
};

export const reconcileMoodleSemester = (input: ReconcileInput): ReconcileResult => {
  const parsed = input.courses.map(parseCourse).filter((c): c is ParsedCourse => c !== null);
  if (parsed.length === 0) return { kind: 'skip', reason: 'no-courses', targetSemester: null };

  const target = Math.max(...parsed.map((c) => c.semester));
  const current = input.currentSemester;
  if (current !== null && target < current) {
    return { kind: 'skip', reason: 'older-semester', targetSemester: target };
  }

  // Um curso por disciplina (o mesmo código pode aparecer duas vezes: sala da turma e sala
  // agrupada). A sala de uma turma só é a turma exata do aluno e ganha da agrupada.
  const parsedByCode = new Map<string, ParsedCourse>();
  for (const course of parsed.filter((c) => c.semester === target)) {
    const existing = parsedByCode.get(course.code);
    const better =
      !existing ||
      (existing.classGroups.length > 1 &&
        (course.classGroups.length === 1 ||
          course.classGroups.length > existing.classGroups.length));
    if (better) parsedByCode.set(course.code, course);
  }
  const targetCourses = [...parsedByCode.values()];

  const cagrOwnsTarget =
    input.scheduleSource?.source === 'cagr' && input.scheduleSource.semester >= target;
  const isTransition = current === null || target > current;

  if (isTransition) {
    if (cagrOwnsTarget) return { kind: 'skip', reason: 'cagr-precedence', targetSemester: target };
    if (!isTransitionWindowOpen(target, current, targetCourses, input.calendars, input.now)) {
      return { kind: 'skip', reason: 'too-early', targetSemester: target };
    }
  } else if (cagrOwnsTarget) {
    return { kind: 'skip', reason: 'cagr-precedence', targetSemester: target };
  }

  // Na virada a grade antiga sai inteira (é de outro semestre); dentro do mesmo semestre
  // nada é removido nem reescrito, só completado. Quem nunca teve semestre (pós, sem
  // CAGR) mantém o que cadastrou à mão.
  const kept = current !== null && isTransition ? [] : input.subjects;
  const keptCodes = new Set(kept.map((s) => upper(s.code)));

  const hydrated: string[] = [];
  let changedExisting = false;
  const subjects = kept.map((subject) => {
    const refreshed = refreshExisting(subject, parsedByCode, input);
    if (refreshed.hydrated) hydrated.push(subject.id);
    if (refreshed.changed) changedExisting = true;
    return refreshed.subject;
  });

  const added: string[] = [];
  const usedIds = new Set(subjects.map((s) => s.id));
  for (const course of targetCourses) {
    if (keptCodes.has(course.code)) continue;
    const { subject } = buildSubject(course, input);
    let id = subject.id;
    for (let n = 2; usedIds.has(id); n++) id = `${subject.id}-${n}`;
    usedIds.add(id);
    subjects.push({ ...subject, id });
    added.push(id);
  }

  if ((!isTransition || current === null) && added.length === 0 && !changedExisting) {
    return { kind: 'skip', reason: 'up-to-date', targetSemester: target };
  }

  return {
    kind: isTransition ? 'transition' : 'incremental',
    targetSemester: target,
    subjects,
    added,
    hydrated,
    ambiguous: subjects.filter((s) => s.pendingClassGroupOptions?.length).map((s) => s.id),
    awaitingCatalog: subjects.filter((s) => s.needsCatalogHydration).map((s) => s.id),
  };
};

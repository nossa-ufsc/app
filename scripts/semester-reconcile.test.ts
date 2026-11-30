/** Motor da virada de semestre pelo Moodle + catálogo. `bun test scripts/semester-reconcile.test.ts`. */
import { describe, expect, test } from 'bun:test';

import type { AcademicCalendar, Subject } from '../types';
import type { MoodleCourse } from '../features/moodle/api/moodle-client';
import {
  DEFAULT_WEEKLY_CLASSES,
  applyClassGroupChoice,
  parseCourse,
  reconcileMoodleSemester,
  orderClassGroupOptions,
  resolveClassGroup,
  type CatalogOfferingLike,
  type ReconcileInput,
} from '../features/semester-transition/utils/reconcile-moodle-semester';

const calendar = (
  semester: string,
  startDate: string,
  endDate: string,
  enrollmentResultDate: string | null = null
) =>
  ({
    semester,
    campus: 'florianopolis',
    startDate,
    endDate,
    enrollmentResultDate,
  }) as unknown as AcademicCalendar;

const CALENDARS = [
  calendar('2026.2', '2026-08-10', '2026-12-12', '2026-07-31'),
  calendar('2027.1', '2027-03-08', '2027-07-10', '2027-02-26'),
];

const ts = (iso: string) => Math.floor(Date.parse(iso) / 1000);

let nextId = 1;
const course = (fullname: string, extra: Partial<MoodleCourse> = {}): MoodleCourse => ({
  id: nextId++,
  shortname: fullname.split(' - ')[0],
  fullname,
  startdate: ts('2027-03-08T03:00:00Z'),
  ...extra,
});

const slot = (weekDay: number, startTime: string, endTime: string, room = 'CTC107') => ({
  weekDay,
  startTime,
  endTime,
  center: 'CTC',
  room,
});

const offering = (
  subjectCode: string,
  classGroup: string,
  schedule = [slot(1, '08:20', '09:10'), slot(1, '09:10', '10:00')],
  subjectName = `Nome ${subjectCode}`
): CatalogOfferingLike => ({
  subjectCode,
  classGroup,
  subjectName,
  weeklyClassCount: schedule.length,
  professors: ['Fulana de Tal'],
  schedule,
});

const catalog = (...offerings: CatalogOfferingLike[]) => {
  const byCode: Record<string, CatalogOfferingLike[]> = {};
  for (const o of offerings) (byCode[o.subjectCode] ??= []).push(o);
  return byCode;
};

const subject = (code: string, classGroup: string, extra: Partial<Subject> = {}): Subject => ({
  id: code,
  name: `Antiga ${code}`,
  code,
  classGroup,
  weeklyClassCount: 2,
  absences: [],
  professors: [],
  schedule: [slot(2, '13:30', '14:20')],
  ...extra,
});

const input = (overrides: Partial<ReconcileInput>): ReconcileInput => ({
  now: new Date('2027-03-01T12:00:00-03:00'),
  currentSemester: 20262,
  subjects: [subject('INE5642', '07238')],
  courses: [],
  calendars: CALENDARS,
  scheduleSource: { semester: 20262, source: 'cagr' },
  catalogByCode: null,
  userCourseCode: '238',
  ...overrides,
});

describe('parseCourse', () => {
  test('idnumber da UFSC vem antes do nome', () => {
    const parsed = parseCourse(
      course('INE5643-07238 (20241) - Data Warehouse', {
        idnumber: 'turma|CAGR|GR|238|20271|INE5643|07238',
      })
    )!;
    expect(parsed).toMatchObject({
      code: 'INE5643',
      classGroups: ['07238'],
      semester: 20271,
      name: 'Data Warehouse',
    });
  });

  test('turma agrupada (idnumber vazio) sai do nome', () => {
    const parsed = parseCourse(
      course('EGC5018-08238/08304/09318 (20252) - Introdução a Gestão da Inovação', {
        idnumber: '',
      })
    )!;
    expect(parsed.classGroups).toEqual(['08238', '08304', '09318']);
    expect(parsed.semester).toBe(20252);
  });

  test('sala que não é disciplina fica de fora', () => {
    expect(parseCourse(course('DCE Luís Travassos (Diretório Central dos Estudantes)'))).toBeNull();
    expect(parseCourse(course('INE5643-07238 - Sem semestre'))).toBeNull();
  });
});

describe('janela da virada', () => {
  const courses = [
    course('INE5402-01208A (20271) - Programação Orientada a Objetos I', {
      startdate: ts('2027-03-08T03:00:00Z'),
    }),
  ];

  test('depois do resultado da matrícula vira', () => {
    const result = reconcileMoodleSemester(
      input({ courses, catalogByCode: catalog(offering('INE5402', '01208A')) })
    );
    expect(result.kind).toBe('transition');
  });

  test('professor que cria a sala meses antes não vira o semestre', () => {
    const early = [
      course('INE5402-01208A (20271) - Programação Orientada a Objetos I', {
        startdate: ts('2027-03-08T03:00:00Z'),
      }),
    ];
    const result = reconcileMoodleSemester(
      input({ courses: early, now: new Date('2026-11-29T12:00:00-03:00') })
    );
    expect(result).toEqual({ kind: 'skip', reason: 'too-early', targetSemester: 20271 });
  });

  test('sem calendário do semestre novo: vale o fim do semestre atual', () => {
    const result = reconcileMoodleSemester(
      input({
        courses: [course('INE5402-01208A (20271) - POO I', { startdate: 0 })],
        calendars: [CALENDARS[0]],
        now: new Date('2026-12-20T12:00:00-03:00'),
      })
    );
    expect(result.kind).toBe('transition');
  });

  test('sem calendário nenhum: curso começando a até 21 dias de hoje', () => {
    const now = new Date('2027-02-20T12:00:00-03:00');
    const near = reconcileMoodleSemester(input({ courses, calendars: [], now }));
    expect(near.kind).toBe('transition');
    const far = reconcileMoodleSemester(
      input({ courses, calendars: [], now: new Date('2027-01-20T12:00:00-03:00') })
    );
    expect(far).toMatchObject({ kind: 'skip', reason: 'too-early' });
  });
});

describe('virada', () => {
  test('monta a grade nova com o catálogo e larga a do semestre anterior', () => {
    const result = reconcileMoodleSemester(
      input({
        subjects: [
          subject('INE5642', '07238', {
            absences: [{ id: 'a', date: '2026-09-01', count: 2, isManual: true }],
          }),
        ],
        courses: [
          course('INE5402-01208A (20271) - Programação Orientada a Objetos I', {
            idnumber: 'turma|CAGR|GR|208|20271|INE5402|01208A',
          }),
          course('INE5643-07238 (20262) - Data Warehouse'),
        ],
        catalogByCode: catalog(
          offering('INE5402', '01208A', undefined, 'Programação Orientada a Objetos I')
        ),
      })
    );
    if (result.kind !== 'transition') throw new Error(result.kind);
    expect(result.targetSemester).toBe(20271);
    expect(result.subjects).toEqual([
      {
        id: 'INE5402',
        name: 'Programação Orientada a Objetos I',
        code: 'INE5402',
        classGroup: '01208A',
        weeklyClassCount: 2,
        absences: [],
        professors: ['Fulana de Tal'],
        schedule: [slot(1, '08:20', '09:10'), slot(1, '09:10', '10:00')],
      },
    ]);
    expect(result.added).toEqual(['INE5402']);
    expect(result.awaitingCatalog).toEqual([]);
  });

  test('catálogo fora do ar: entra sem horário e esperando o catálogo', () => {
    const result = reconcileMoodleSemester(
      input({ courses: [course('INE5402-01208A (20271) - POO I')], catalogByCode: null })
    );
    if (result.kind !== 'transition') throw new Error(result.kind);
    expect(result.subjects[0]).toMatchObject({
      code: 'INE5402',
      classGroup: '01208A',
      name: 'POO I',
      schedule: [],
      weeklyClassCount: DEFAULT_WEEKLY_CLASSES,
      needsCatalogHydration: true,
    });
    expect(result.awaitingCatalog).toEqual(['INE5402']);
  });

  test('sala repetida da mesma disciplina vira uma disciplina só', () => {
    const result = reconcileMoodleSemester(
      input({
        courses: [
          course('EGC5018-08238 (20271) - Gestão da Inovação'),
          course('EGC5018-08238/08304 (20271) - Gestão da Inovação'),
        ],
      })
    );
    if (result.kind !== 'transition') throw new Error(result.kind);
    expect(result.subjects.map((s) => s.code)).toEqual(['EGC5018']);
  });

  test('cursos só de semestres passados ou nenhum curso: nada a fazer', () => {
    expect(
      reconcileMoodleSemester(input({ courses: [course('INE5643-07238 (20241) - DW')] }))
    ).toEqual({ kind: 'skip', reason: 'older-semester', targetSemester: 20241 });
    expect(reconcileMoodleSemester(input({ courses: [course('CASIN')] }))).toEqual({
      kind: 'skip',
      reason: 'no-courses',
      targetSemester: null,
    });
  });
});

describe('precedência do CAGR', () => {
  const courses = [
    course('INE5402-01208A (20271) - POO I'),
    course('INE5403-01208A (20271) - Discreta'),
  ];

  test('semestre importado pelo CAGR não é tocado pelo Moodle', () => {
    const result = reconcileMoodleSemester(
      input({
        currentSemester: 20271,
        subjects: [subject('INE5402', '01208A')],
        scheduleSource: { semester: 20271, source: 'cagr' },
        courses,
      })
    );
    expect(result).toEqual({ kind: 'skip', reason: 'cagr-precedence', targetSemester: 20271 });
  });

  test('grade montada pelo Moodle recebe as matérias novas', () => {
    const result = reconcileMoodleSemester(
      input({
        currentSemester: 20271,
        subjects: [subject('INE5402', '01208A')],
        scheduleSource: { semester: 20271, source: 'moodle' },
        courses,
      })
    );
    expect(result).toMatchObject({ kind: 'incremental', added: ['INE5403'] });
  });
});

describe('sync no mesmo semestre', () => {
  const base = {
    currentSemester: 20271,
    scheduleSource: { semester: 20271, source: 'moodle' as const },
  };

  test('adiciona a matéria nova sem mexer nas outras', () => {
    const edited = subject('INE5402', '01208A', {
      absences: [{ id: 'x', date: '2027-03-15', count: 2, isManual: true }],
      schedule: [slot(3, '10:10', '11:00', 'sala que o aluno corrigiu')],
      ignored: true,
    });
    const manual = subject('XYZ0001', '', { manual: true });
    const result = reconcileMoodleSemester(
      input({
        ...base,
        subjects: [edited, manual],
        courses: [
          course('INE5402-01208A (20271) - POO I'),
          course('INE5403-01208A (20271) - Discreta'),
        ],
        catalogByCode: catalog(offering('INE5402', '01208A'), offering('INE5403', '01208A')),
      })
    );
    if (result.kind !== 'incremental') throw new Error(result.kind);
    expect(result.subjects[0]).toEqual(edited);
    expect(result.subjects[1]).toEqual(manual);
    expect(result.subjects[2]).toMatchObject({ code: 'INE5403', classGroup: '01208A' });
    expect(result.added).toEqual(['INE5403']);
  });

  test('curso que some do Moodle não tira a matéria da grade', () => {
    const kept = subject('INE5402', '01208A');
    const result = reconcileMoodleSemester(
      input({ ...base, subjects: [kept], courses: [course('INE5403-01208A (20271) - Discreta')] })
    );
    if (result.kind !== 'incremental') throw new Error(result.kind);
    expect(result.subjects[0]).toEqual(kept);
  });

  test('nada novo: up-to-date', () => {
    const result = reconcileMoodleSemester(
      input({
        ...base,
        subjects: [subject('INE5402', '01208A')],
        courses: [course('INE5402-01208A (20271) - POO I')],
      })
    );
    expect(result).toEqual({ kind: 'skip', reason: 'up-to-date', targetSemester: 20271 });
  });

  test('catálogo chega depois: completa horário e tira a marca', () => {
    const waiting = subject('INE5402', '01208A', {
      schedule: [],
      weeklyClassCount: DEFAULT_WEEKLY_CLASSES,
      needsCatalogHydration: true,
      absences: [{ id: 'x', date: '2027-03-15', count: 1, isManual: true }],
    });
    const result = reconcileMoodleSemester(
      input({
        ...base,
        subjects: [waiting],
        courses: [course('INE5402-01208A (20271) - POO I')],
        catalogByCode: catalog(offering('INE5402', '01208A')),
      })
    );
    if (result.kind !== 'incremental') throw new Error(result.kind);
    expect(result.hydrated).toEqual(['INE5402']);
    expect(result.subjects[0].needsCatalogHydration).toBeUndefined();
    expect(result.subjects[0].schedule).toHaveLength(2);
    expect(result.subjects[0].weeklyClassCount).toBe(2);
    expect(result.subjects[0].absences).toEqual(waiting.absences);
  });
});

describe('turmas agrupadas', () => {
  const grouped = course('EGC5018-08238/08304/09318 (20271) - Gestão da Inovação');
  const parsed = parseCourse(grouped)!;

  test('1º: grupo da turma no Moodle', () => {
    expect(
      resolveClassGroup(
        parsed,
        [
          { name: 'Grupo S12' },
          { name: 'EGC5018-08304 (20271)', idnumber: 'agrupamento_1:EGC5018-08304 (20271)' },
        ],
        null
      )
    ).toBe('08304');
  });

  test('código do curso não escolhe sozinho, só ordena as opções', () => {
    // Caso real (2025.2): aluno do curso 238 na turma 08304.
    expect(resolveClassGroup(parsed, [{ name: 'Grupo S12' }], null)).toBeNull();
    expect(orderClassGroupOptions(['08304', '08238', '09318'], '238')).toEqual([
      '08238',
      '08304',
      '09318',
    ]);
    expect(orderClassGroupOptions(['08304', '08238'], null)).toEqual(['08304', '08238']);
  });

  test('2º: mesmo horário em todas as turmas', () => {
    const same = catalog(
      offering('EGC5018', '08238'),
      offering('EGC5018', '08304'),
      offering('EGC5018', '09318')
    );
    expect(resolveClassGroup(parsed, [], same.EGC5018)).toBe('08238');
    const different = catalog(
      offering('EGC5018', '08238'),
      offering('EGC5018', '08304', [slot(4, '18:30', '19:20')]),
      offering('EGC5018', '09318')
    );
    expect(resolveClassGroup(parsed, [], different.EGC5018)).toBeNull();
  });

  test('ambígua: entra sem horário com as opções; o grupo aparecendo depois resolve', () => {
    const different = catalog(
      offering('EGC5018', '08238'),
      offering('EGC5018', '08304', [slot(4, '18:30', '19:20')]),
      offering('EGC5018', '09318')
    );
    const first = reconcileMoodleSemester(
      input({ courses: [grouped], userCourseCode: '999', catalogByCode: different })
    );
    if (first.kind !== 'transition') throw new Error(first.kind);
    expect(first.subjects[0]).toMatchObject({
      classGroup: '',
      schedule: [],
      pendingClassGroupOptions: ['08238', '08304', '09318'],
    });
    expect(first.ambiguous).toEqual(['EGC5018']);

    const second = reconcileMoodleSemester(
      input({
        currentSemester: 20271,
        scheduleSource: { semester: 20271, source: 'moodle' },
        subjects: first.subjects,
        courses: [grouped],
        userCourseCode: '999',
        catalogByCode: different,
        userGroupsByCourseId: { [grouped.id]: [{ name: 'EGC5018-08304 (20271)' }] },
      })
    );
    if (second.kind !== 'incremental') throw new Error(second.kind);
    expect(second.subjects[0]).toMatchObject({
      classGroup: '08304',
      schedule: [slot(4, '18:30', '19:20')],
    });
    expect(second.subjects[0].pendingClassGroupOptions).toBeUndefined();
    expect(second.hydrated).toEqual(['EGC5018']);
    expect(second.ambiguous).toEqual([]);
  });

  test('escolha do aluno no picker', () => {
    const pending = subject('EGC5018', '', {
      schedule: [],
      pendingClassGroupOptions: ['08238', '08304'],
    });
    const chosen = applyClassGroupChoice(pending, '08304', [offering('EGC5018', '08304')]);
    expect(chosen.classGroup).toBe('08304');
    expect(chosen.pendingClassGroupOptions).toBeUndefined();
    expect(chosen.schedule).toHaveLength(2);
    const noCatalog = applyClassGroupChoice(pending, '08238', null);
    expect(noCatalog).toMatchObject({ classGroup: '08238', needsCatalogHydration: true });
  });
});

describe('sem CAGR (pós-graduação)', () => {
  test('sem semestre salvo: adiciona os cursos e mantém o que foi cadastrado à mão', () => {
    const manual = subject('PGX1001', 'A', { manual: true });
    const result = reconcileMoodleSemester(
      input({
        currentSemester: null,
        scheduleSource: null,
        userCourseCode: null,
        subjects: [manual],
        courses: [course('INE5402-01208A (20271) - POO I')],
      })
    );
    if (result.kind !== 'transition') throw new Error(result.kind);
    expect(result.subjects[0]).toEqual(manual);
    expect(result.added).toEqual(['INE5402']);
  });
});

describe('achados da revisão', () => {
  const moodleBase = {
    currentSemester: 20271,
    scheduleSource: { semester: 20271, source: 'moodle' as const },
  };

  test('com calendário oficial, sala aberta cedo pelo professor não vira a grade', () => {
    // 20/11: provas de 2026.2; resultado de 2027.1 só em fev. A sala nova "começa" hoje.
    const now = new Date('2026-11-20T12:00:00-03:00');
    const result = reconcileMoodleSemester(
      input({
        now,
        courses: [
          course('INE5402-01208A (20271) - POO I', { startdate: Math.floor(now.getTime() / 1000) }),
        ],
      })
    );
    expect(result).toMatchObject({ kind: 'skip', reason: 'too-early' });
  });

  test('sem calendário, curso já em andamento há semanas ainda entra', () => {
    const result = reconcileMoodleSemester(
      input({
        calendars: [],
        now: new Date('2027-04-20T12:00:00-03:00'),
        courses: [course('INE5402-01208A (20271) - POO I')],
      })
    );
    expect(result.kind).toBe('transition');
  });

  test('semestre especial (férias) e idnumber malformado são ignorados', () => {
    expect(parseCourse(course('INE5402-01208A (20263) - Curso de verão'))).toBeNull();
    expect(parseCourse(course('X', { idnumber: 'turma|CAGR|GR|238|20271||' }))).toBeNull();
    const result = reconcileMoodleSemester(
      input({
        currentSemester: 20261,
        scheduleSource: { semester: 20261, source: 'moodle' },
        subjects: [subject('INE5402', '01208A')],
        courses: [
          course('MTM3110-01208A (20263) - Verão'),
          course('INE5402-01208A (20261) - POO I'),
        ],
      })
    );
    expect(result).toMatchObject({ kind: 'skip', reason: 'up-to-date', targetSemester: 20261 });
  });

  test('sala da turma exata ganha da sala agrupada', () => {
    const result = reconcileMoodleSemester(
      input({
        courses: [
          course('EGC5018-08238/08304 (20271) - Gestão da Inovação'),
          course('EGC5018-08238 (20271) - Gestão da Inovação'),
        ],
        userCourseCode: '999',
      })
    );
    if (result.kind !== 'transition') throw new Error(result.kind);
    expect(result.subjects[0]).toMatchObject({ code: 'EGC5018', classGroup: '08238' });
    expect(result.ambiguous).toEqual([]);
  });

  test('turma descoberta pelo grupo é salva mesmo com o catálogo fora do ar', () => {
    const grouped = course('EGC5018-08238/08304 (20271) - Gestão da Inovação');
    const pending = subject('EGC5018', '', {
      schedule: [],
      pendingClassGroupOptions: ['08238', '08304'],
    });
    const result = reconcileMoodleSemester(
      input({
        ...moodleBase,
        subjects: [pending],
        courses: [grouped],
        catalogByCode: null,
        userGroupsByCourseId: { [grouped.id]: [{ name: 'EGC5018-08304 (20271)' }] },
      })
    );
    if (result.kind !== 'incremental') throw new Error(result.kind);
    expect(result.subjects[0]).toMatchObject({ classGroup: '08304', needsCatalogHydration: true });
    expect(result.subjects[0].pendingClassGroupOptions).toBeUndefined();
  });

  test('horário preenchido à mão não é sobrescrito quando o catálogo chega', () => {
    const edited = subject('INE5402', '01208A', {
      needsCatalogHydration: true,
      schedule: [slot(5, '18:30', '19:20', 'sala do aluno')],
    });
    const result = reconcileMoodleSemester(
      input({
        ...moodleBase,
        subjects: [edited],
        courses: [course('INE5402-01208A (20271) - POO I')],
        catalogByCode: catalog(offering('INE5402', '01208A')),
      })
    );
    expect(result).toMatchObject({ kind: 'skip', reason: 'up-to-date' });
  });
});

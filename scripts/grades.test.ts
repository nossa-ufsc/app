/** Notas: parser do Moodle, simulador, junção com notas manuais e reconciliação. `bun test scripts/grades.test.ts`. */
import { describe, expect, test } from 'bun:test';

import {
  parseMoodleGradesReport,
  type MoodleGradeItem,
  type MoodleGradesTableRow,
} from '../features/moodle/api/moodle-client';
import type { MoodleSubjectGrades } from '../features/moodle/hooks/use-moodle-store';
import {
  PASSING_GRADE,
  normalizeWeights,
  simulateGrades,
} from '../features/moodle/utils/grade-simulator';
import { resolveGrades, seedCustomItems } from '../features/grades/utils/resolve-grades';
import { MISSING_GRACE_MS, reconcilePlan } from '../features/grades/utils/reconcile';
import type { GradePlan } from '../features/grades/types';

const USER = 99;

const header = (catId: number, name: string, parents: number[]): MoodleGradesTableRow => ({
  itemname: { class: 'level2 category column-itemname', id: `cat_${catId}_${USER}`, content: name },
  parentcategories: parents,
});

const row = (
  itemId: number | null,
  name: string,
  parents: number[],
  weight: string,
  grade = '-',
  contribution?: string
): MoodleGradesTableRow => ({
  itemname: {
    class: 'level3 item column-itemname',
    id: itemId === null ? '' : `row_${itemId}_${USER}`,
    content: name,
  },
  weight: { content: weight },
  grade: { content: grade },
  range: { content: '0,00–10,00' },
  contributiontocoursetotal: contribution ? { content: contribution } : undefined,
  parentcategories: parents,
});

const total = (parents: number[], weight: string, grade = '-'): MoodleGradesTableRow => ({
  itemname: { class: 'level2 baggt column-itemname', content: 'Total da categoria' },
  weight: { content: weight },
  grade: { content: grade },
  parentcategories: parents,
});

const courseTotal = (grade: string): MoodleGradesTableRow => ({
  itemname: { class: 'level1 baggt courseitem column-itemname', content: 'Total do curso' },
  grade: { content: grade },
  parentcategories: [],
});

const flat = (
  id: number,
  name: string,
  graderaw: number | null,
  extra: Partial<MoodleGradeItem> = {}
): MoodleGradeItem => ({
  id,
  itemname: name,
  itemtype: 'mod',
  itemmodule: 'assign',
  graderaw,
  gradeformatted: graderaw === null ? '-' : String(graderaw),
  grademin: 0,
  grademax: 10,
  ...extra,
});

const courseItem = (graderaw: number | null, grademax = 10): MoodleGradeItem => ({
  id: 1,
  itemname: null,
  itemtype: 'course',
  itemmodule: null,
  graderaw,
  gradeformatted: graderaw === null ? '-' : String(graderaw),
  grademin: 0,
  grademax,
});

const toStored = (
  report: ReturnType<typeof parseMoodleGradesReport>,
  courseId = 500
): MoodleSubjectGrades => ({
  courseId,
  overviewGrade: report.overviewGrade,
  rawGrade: report.rawGrade,
  courseGradeMax: report.courseGradeMax,
  items: report.items,
  groups: report.groups,
  isFinal: report.isFinal,
  passed: report.passed,
  updatedAt: 0,
});

const weightsById = (items: MoodleGradeItem[]) =>
  Object.fromEntries(items.map((i) => [i.itemname, i.effectiveWeightPct]));

describe('parser do Moodle', () => {
  test('itens soltos na raiz não somem quando existe categoria com peso', () => {
    const rows = [
      header(1, 'Curso', []),
      row(101, 'P1', [1], '35,00 %', '8,00'),
      row(102, 'P2', [1], '35,00 %'),
      header(10, 'Listas', [1]),
      row(111, 'L1', [1, 10], '50,00 %', '10,00'),
      row(112, 'L2', [1, 10], '50,00 %', '8,00'),
      total([1, 10], '30,00 %', '9,00'),
      courseTotal('-'),
    ];
    const items = [
      flat(101, 'P1', 8),
      flat(102, 'P2', null),
      flat(111, 'L1', 10),
      flat(112, 'L2', 8),
    ];
    const report = parseMoodleGradesReport(rows, items, 500);
    expect(weightsById(report.items)).toEqual({ P1: 35, P2: 35, L1: 15, L2: 15 });

    const resolved = resolveGrades(toStored(report), null);
    expect(resolved.sim.earnedPoints).toBeCloseTo(5.5);
    expect(resolved.sim.evaluatedWeightPct).toBe(65);
    // Falta 0,25 em 35% de peso.
    expect(resolved.sim.neededOnRemaining).toBeCloseTo(0.71, 2);
  });

  test('categorias aninhadas multiplicam o peso ao longo da cadeia', () => {
    const rows = [
      header(1, 'Curso', []),
      header(20, 'A', [1]),
      header(21, 'Sub1', [1, 20]),
      row(201, 'x', [1, 20, 21], '100,00 %', '10,00'),
      total([1, 20, 21], '60,00 %'),
      header(22, 'Sub2', [1, 20]),
      row(202, 'y', [1, 20, 22], '100,00 %', '5,00'),
      total([1, 20, 22], '40,00 %'),
      total([1, 20], '50,00 %'),
      header(30, 'B', [1]),
      row(301, 'z', [1, 30], '100,00 %'),
      total([1, 30], '50,00 %'),
      courseTotal('-'),
    ];
    const report = parseMoodleGradesReport(rows, [], 500);
    expect(weightsById(report.items).x).toBeCloseTo(30);
    expect(weightsById(report.items).y).toBeCloseTo(20);
    expect(weightsById(report.items).z).toBeCloseTo(50);
  });

  test('nomes repetidos em categorias diferentes têm ids diferentes', () => {
    const rows = [
      header(1, 'Curso', []),
      header(10, 'U1', [1]),
      row(111, 'Lista 1', [1, 10], '100,00 %', '7,00'),
      total([1, 10], '50,00 %'),
      header(20, 'U2', [1]),
      row(211, 'Lista 1', [1, 20], '100,00 %'),
      total([1, 20], '50,00 %'),
    ];
    const items = [flat(111, 'Lista 1', 7), flat(211, 'Lista 1', null)];
    const report = parseMoodleGradesReport(rows, items);
    expect(report.items.map((i) => i.id)).toEqual([111, 211]);
    expect(report.items.map((i) => i.graderaw)).toEqual([7, null]);
    expect(report.items.every((i) => i.stableId)).toBe(true);
  });

  test('sem id na linha, nome repetido não é rastreável e nome único casa pelo nome', () => {
    const rows = [
      header(1, 'Curso', []),
      row(null, 'Lista', [1], '25,00 %'),
      row(null, 'Lista', [1], '25,00 %'),
      row(null, 'Prova', [1], '50,00 %'),
    ];
    const items = [flat(7, 'Lista', null), flat(8, 'Lista', null), flat(9, 'Prova', null)];
    const report = parseMoodleGradesReport(rows, items);
    expect(report.items.map((i) => i.stableId)).toEqual([false, false, true]);
    expect(report.items[2].id).toBe(9);
    expect(new Set(report.items.map((i) => i.id)).size).toBe(3);
  });

  test('total em 0–100 é normalizado', () => {
    const rows = [
      header(1, 'Curso', []),
      row(101, 'P1', [1], '100,00 %', '80,00'),
      courseTotal('80,00'),
    ];
    const items = [flat(101, 'P1', 80, { grademax: 100 }), courseItem(80, 100)];
    const report = parseMoodleGradesReport(rows, items);
    expect(report.courseGradeMax).toBe(100);
    expect(report.passed).toBe(true);
    const resolved = resolveGrades(toStored(report), null);
    expect(resolved.moodleTotal).toBeCloseTo(8);
    expect(resolved.items[0].grade10).toBeCloseTo(8);
  });

  test('peso zero (bônus/recuperação) não impede a matéria de fechar', () => {
    const rows = [
      header(1, 'Curso', []),
      row(101, 'P1', [1], '100,00 %', '7,00'),
      row(102, 'Recuperação', [1], '0,00 %'),
      courseTotal('7,00'),
    ];
    const items = [flat(101, 'P1', 7), flat(102, 'Recuperação', null), courseItem(7)];
    const report = parseMoodleGradesReport(rows, items);
    expect(report.isFinal).toBe(true);
  });

  test('sem tabela, usa a lista plana', () => {
    const items = [
      flat(101, 'P1', 6, { weightformatted: '50,00 %' }),
      flat(102, 'P2', null, { weightformatted: '50,00 %' }),
    ];
    const report = parseMoodleGradesReport([], items);
    expect(report.items.map((i) => i.effectiveWeightPct)).toEqual([50, 50]);
    expect(report.items.every((i) => i.stableId)).toBe(true);
  });
});

describe('simulador', () => {
  test('corte em 5,75', () => {
    const passed = simulateGrades([
      { key: 'a', weight: 50, grade10: 5.75 },
      { key: 'b', weight: 50, grade10: 5.75 },
    ]);
    expect(passed.alreadyPassed).toBe(true);
    expect(passed.impossible).toBe(false);
    const failed = simulateGrades([{ key: 'a', weight: 100, grade10: 5.7 }]);
    expect(failed.impossible).toBe(true);
    expect(PASSING_GRADE).toBe(5.75);
  });

  test('pesos faltando dividem o que sobra', () => {
    expect(
      normalizeWeights([
        { key: 'a', weight: 60 },
        { key: 'b', weight: null },
        { key: 'c', weight: null },
      ])
    ).toEqual({ a: 60, b: 20, c: 20 });
    expect(
      normalizeWeights([
        { key: 'a', weight: null },
        { key: 'b', weight: null },
      ])
    ).toEqual({
      a: 50,
      b: 50,
    });
  });

  test('simulação não mexe nas notas reais', () => {
    const entries = [
      { key: 'a', weight: 50, grade10: 4 },
      { key: 'b', weight: 50, grade10: null },
    ];
    const real = simulateGrades(entries);
    const simulated = simulateGrades(entries, { overrides: { b: 8 } });
    expect(real.neededOnRemaining).toBeCloseTo(7.5);
    expect(simulated.earnedPoints).toBeCloseTo(6);
    expect(simulated.alreadyPassed).toBe(true);
    expect(entries[1].grade10).toBeNull();
  });
});

const baseRows = [
  header(1, 'Curso', []),
  row(101, 'P1', [1], '50,00 %', '8,00', '40,00 %'),
  row(102, 'P2', [1], '50,00 %'),
  courseTotal('8,00'),
];
const baseItems = [flat(101, 'P1', 8), flat(102, 'P2', null), courseItem(8)];

const plan = (over: Partial<GradePlan> = {}): GradePlan => ({
  key: 'INE5401:20262',
  mode: 'moodle',
  courseId: 500,
  gradeEdits: {},
  items: [],
  notices: [],
  updatedAt: 0,
  ...over,
});

describe('junção Moodle + manual', () => {
  const moodle = toStored(parseMoodleGradesReport(baseRows, baseItems, 500));

  test('sem nada manual, mostra os números do Moodle', () => {
    const r = resolveGrades(moodle, null);
    expect(r.mode).toBe('moodle');
    expect(r.hasManual).toBe(false);
    expect(r.partialAverage).toBeCloseTo(8); // média do Moodle (só o que saiu)
    expect(r.earnedPoints).toBeCloseTo(4); // régua: 40% do curso
    expect(r.items[1].editable).toBe(true);
  });

  test('nota manual preenche o que ainda não saiu', () => {
    const r = resolveGrades(
      moodle,
      plan({ gradeEdits: { '102': { value: 6, max: 10, editedAt: 0 } } })
    );
    expect(r.items[1].source).toBe('manual');
    expect(r.hasManual).toBe(true);
    expect(r.partialAverage).toBeCloseTo(7);
    expect(r.earnedPoints).toBeCloseTo(7);
    expect(r.isFinal).toBe(false);
  });

  test('a do Moodle ganha mesmo antes da reconciliação', () => {
    const r = resolveGrades(
      moodle,
      plan({ gradeEdits: { '101': { value: 2, max: 10, editedAt: 0 } } })
    );
    expect(r.items[0].source).toBe('moodle');
    expect(r.items[0].grade10).toBe(8);
    expect(r.items[0].editable).toBe(false);
  });

  test('edições de outro curso não valem', () => {
    const r = resolveGrades(
      moodle,
      plan({ courseId: 400, gradeEdits: { '102': { value: 6, max: 10, editedAt: 0 } } })
    );
    expect(r.items[1].source).toBe('none');
  });

  test('sem Moodle e sem plano: vazio, com a média total como referência', () => {
    const onlyTotal = toStored(parseMoodleGradesReport([courseTotal('7,20')], [courseItem(7.2)]));
    const r = resolveGrades(onlyTotal, null);
    expect(r.mode).toBe('empty');
    expect(r.partialAverage).toBeCloseTo(7.2);
    expect(resolveGrades(null, null).mode).toBe('empty');
  });

  test('avaliações próprias: pesos da pessoa e nota do Moodle pela ligação', () => {
    const custom = plan({
      mode: 'custom',
      items: [
        {
          id: 'a',
          name: 'Prova',
          weight: 70,
          max: 10,
          grade: { value: 2, max: 10, editedAt: 0 },
          moodleItemId: 101,
        },
        {
          id: 'b',
          name: 'Trabalho',
          weight: 30,
          max: 10,
          grade: { value: 9, max: 10, editedAt: 0 },
        },
      ],
    });
    const r = resolveGrades(moodle, custom);
    expect(r.mode).toBe('custom');
    expect(r.items[0].source).toBe('moodle');
    expect(r.items[0].grade10).toBe(8);
    expect(r.items[1].source).toBe('manual');
    expect(r.earnedPoints).toBeCloseTo(8 * 0.7 + 9 * 0.3);
    expect(r.moodleHasWeights).toBe(true);
  });

  test('converter pra avaliações próprias leva pesos, ligações e notas manuais', () => {
    const r = resolveGrades(
      moodle,
      plan({ gradeEdits: { '102': { value: 6, max: 10, editedAt: 0 } } })
    );
    let n = 0;
    const seeded = seedCustomItems(r, () => `id${n++}`);
    expect(seeded.map((i) => [i.name, i.weight, i.moodleItemId])).toEqual([
      ['P1', 50, 101],
      ['P2', 50, 102],
    ]);
    expect(seeded[0].grade).toBeNull();
    expect(seeded[1].grade?.value).toBe(6);
  });
});

describe('reconciliação', () => {
  const published = (grade: number | null) =>
    toStored(
      parseMoodleGradesReport(
        baseRows,
        [flat(101, 'P1', 8), flat(102, 'P2', grade), courseItem(8)],
        500
      )
    );
  const withEdit = plan({ gradeEdits: { '102': { value: 6, max: 10, editedAt: 0 } } });

  test('Moodle lançou nota diferente: a manual sai e fica o aviso', () => {
    const next = reconcilePlan(withEdit, published(7.5), 1000);
    expect(next.gradeEdits['102']).toBeUndefined();
    expect(next.notices).toHaveLength(1);
    expect(next.notices[0]).toMatchObject({ itemName: 'P2', manual10: 6, moodle10: 7.5 });
  });

  test('Moodle lançou a mesma nota: sai sem aviso', () => {
    const next = reconcilePlan(withEdit, published(6), 1000);
    expect(next.gradeEdits['102']).toBeUndefined();
    expect(next.notices).toHaveLength(0);
  });

  test('rodar de novo não duplica nada', () => {
    const once = reconcilePlan(withEdit, published(7.5), 1000);
    expect(reconcilePlan(once, published(7.5), 2000)).toBe(once);
  });

  test('ainda sem nota no Moodle: nada muda', () => {
    expect(reconcilePlan(withEdit, published(null), 1000)).toBe(withEdit);
  });

  test('lista vazia (sync parcial) nunca apaga edições', () => {
    const empty = { ...published(null), items: [] };
    expect(reconcilePlan(withEdit, empty, 1000)).toBe(withEdit);
  });

  test('item sumido: guarda por um tempo e só depois descarta', () => {
    const without = toStored(
      parseMoodleGradesReport(
        [header(1, 'Curso', []), row(101, 'P1', [1], '100,00 %', '8,00')],
        [flat(101, 'P1', 8)],
        500
      )
    );
    const marked = reconcilePlan(withEdit, without, 1000);
    expect(marked.gradeEdits['102'].missingSince).toBe(1000);
    const still = reconcilePlan(marked, without, 1000 + MISSING_GRACE_MS - 1);
    expect(still.gradeEdits['102']).toBeDefined();
    const gone = reconcilePlan(marked, without, 1000 + MISSING_GRACE_MS + 1);
    expect(gone.gradeEdits['102']).toBeUndefined();
    // Voltou a aparecer: some a marca.
    const back = reconcilePlan(marked, published(null), 2000);
    expect(back.gradeEdits['102'].missingSince).toBeUndefined();
  });

  test('curso trocou: edições e ligações do curso antigo saem', () => {
    const old = plan({
      courseId: 400,
      gradeEdits: { '102': { value: 6, max: 10, editedAt: 0 } },
      mode: 'custom',
      items: [{ id: 'a', name: 'P', weight: 100, max: 10, grade: null, moodleItemId: 9 }],
    });
    const next = reconcilePlan(old, published(null), 1000);
    expect(next.courseId).toBe(500);
    expect(next.gradeEdits).toEqual({});
    expect(next.items[0].moodleItemId).toBeUndefined();
  });

  test('avaliação própria ligada: nota do Moodle substitui a manual', () => {
    const custom = plan({
      mode: 'custom',
      items: [
        {
          id: 'a',
          name: 'Prova 2',
          weight: 100,
          max: 10,
          grade: { value: 9, max: 10, editedAt: 0 },
          moodleItemId: 102,
        },
      ],
    });
    const next = reconcilePlan(custom, published(7), 1000);
    expect(next.items[0].grade).toBeNull();
    expect(next.notices[0]).toMatchObject({ itemName: 'Prova 2', manual10: 9, moodle10: 7 });
  });

  test('escalas diferentes são comparadas em 0..10', () => {
    const edit = plan({ gradeEdits: { '102': { value: 7.5, max: 10, editedAt: 0 } } });
    const moodle = toStored(
      parseMoodleGradesReport(
        baseRows,
        [flat(101, 'P1', 8), flat(102, 'P2', 75, { grademax: 100 })],
        500
      )
    );
    const next = reconcilePlan(edit, moodle, 1000);
    expect(next.notices).toHaveLength(0);
  });
});

describe('entrada e simulação', () => {
  test('nota digitada: só número inteiro ou com uma vírgula', async () => {
    const { parseGradeInput } = await import('../features/grades/utils/format');
    expect(parseGradeInput('7,5')).toBe(7.5);
    expect(parseGradeInput(' 8 ')).toBe(8);
    expect(parseGradeInput(',5')).toBe(0.5);
    for (const bad of ['7, 5', '7..5', '7,5,0', '8a', '', '-1']) {
      expect(parseGradeInput(bad)).toBeNull();
    }
  });

  test('simulação em avaliação que ganhou nota no Moodle é ignorada', () => {
    const moodle = toStored(parseMoodleGradesReport(baseRows, baseItems, 500));
    const r = resolveGrades(moodle, null, { '101': 2, '102': 9 });
    expect(r.items[0].simulated10).toBeNull();
    expect(r.items[1].simulated10).toBe(9);
    expect(r.projection?.earnedPoints).toBeCloseTo(8 * 0.5 + 9 * 0.5);
    // Os números reais não mudam com a simulação.
    expect(r.sim.earnedPoints).toBeCloseTo(4);
  });
});

describe('casos da segunda revisão', () => {
  test('item sem peso dentro de categoria de peso 0 pesa 0 e não impede de fechar', () => {
    const rows = [
      header(1, 'Curso', []),
      row(101, 'P1', [1], '100,00 %', '8,00'),
      header(50, 'Recuperação', [1]),
      row(501, 'Rec', [1, 50], '-'),
      total([1, 50], '0,00 %'),
      courseTotal('8,00'),
    ];
    const items = [flat(101, 'P1', 8), flat(501, 'Rec', null), courseItem(8)];
    const report = parseMoodleGradesReport(rows, items);
    expect(report.items.find((i) => i.itemname === 'Rec')?.effectiveWeightPct).toBe(0);
    expect(report.isFinal).toBe(true);
  });

  test('só a tabela (lista plana falhou) num curso de 0 a 100', () => {
    const rows: MoodleGradesTableRow[] = [
      header(1, 'Curso', []),
      { ...row(101, 'P1', [1], '100,00 %', '40,00'), range: { content: '0,00&ndash;100,00' } },
      {
        ...courseTotal('40,00'),
        range: { content: '0,00&ndash;100,00' },
      },
    ];
    const report = parseMoodleGradesReport(rows, []);
    expect(report.courseGradeMax).toBe(100);
    expect(report.items[0].grademax).toBe(100);
    expect(report.passed).toBe(false);
  });

  test('simulação nunca passa por cima de nota real', () => {
    const r = simulateGrades(
      [
        { key: 'a', weight: 50, grade10: 4 },
        { key: 'b', weight: 50, grade10: null },
      ],
      { overrides: { a: 10, b: 6 } }
    );
    expect(r.earnedPoints).toBeCloseTo(5);
  });

  test('peso pendente pequeno não vira "nada em aberto"', () => {
    const r = simulateGrades([
      { key: 'a', weight: 99.7, grade10: 8 },
      { key: 'b', weight: 0.3, grade10: null },
    ]);
    expect(r.remainingWeightPct).toBeGreaterThan(0);
  });

  test('avisos de avaliações com o mesmo nome têm ids diferentes', () => {
    const rows = [
      header(1, 'Curso', []),
      header(10, 'U1', [1]),
      row(111, 'Lista 1', [1, 10], '100,00 %', '7,00'),
      total([1, 10], '50,00 %'),
      header(20, 'U2', [1]),
      row(211, 'Lista 1', [1, 20], '100,00 %', '9,00'),
      total([1, 20], '50,00 %'),
    ];
    const moodle = toStored(
      parseMoodleGradesReport(rows, [flat(111, 'Lista 1', 7), flat(211, 'Lista 1', 9)], 500)
    );
    const next = reconcilePlan(
      plan({
        gradeEdits: {
          '111': { value: 5, max: 10, editedAt: 0 },
          '211': { value: 5, max: 10, editedAt: 0 },
        },
      }),
      moodle,
      1000
    );
    expect(next.notices).toHaveLength(2);
    expect(next.notices[0].id).not.toBe(next.notices[1].id);
  });
});

describe('sugestões da turma (servidor)', () => {
  test('normaliza, barra link e peso que some no arredondamento', async () => {
    const { normalizeSchemeItems } = await import('../convex/gradeSchemes');
    const a = normalizeSchemeItems([
      { name: '  Prova  1 ', weight: 4 },
      { name: 'Trabalho', weight: 6 },
    ]);
    expect(a.items).toEqual([
      { name: 'Prova 1', weight: 40 },
      { name: 'Trabalho', weight: 60 },
    ]);
    // Mesmo fingerprint com outra ordem, acento e caixa.
    const b = normalizeSchemeItems([
      { name: 'trabalho', weight: 60 },
      { name: 'PROVA 1', weight: 40 },
    ]);
    expect(b.fingerprint).toBe(a.fingerprint);
    expect(() => normalizeSchemeItems([{ name: 'veja bit.ly/x', weight: 1 }])).toThrow();
    expect(() => normalizeSchemeItems([{ name: 'a\nb', weight: 1 }])).toThrow();
    expect(() => normalizeSchemeItems([])).toThrow();
    expect(() =>
      normalizeSchemeItems([
        { name: 'P1', weight: 1000 },
        { name: 'P2', weight: 0.01 },
      ])
    ).toThrow();
  });
});

describe('regras da UFSC', () => {
  test('arredondamento e recuperação', async () => {
    const { roundUfsc, outcomeOf, recoveryNeeded } = await import('../features/grades/utils/ufsc');
    expect(roundUfsc(5.75)).toBe(6);
    expect(roundUfsc(5.7)).toBe(5.5);
    expect(roundUfsc(2.75)).toBe(3);
    expect(roundUfsc(2.7)).toBe(2.5);
    expect(outcomeOf(5.75)).toBe('passed');
    expect(outcomeOf(5.7)).toBe('recovery');
    expect(outcomeOf(2.75)).toBe('recovery');
    expect(outcomeOf(2.7)).toBe('failed');
    expect(recoveryNeeded(4)).toBeCloseTo(7.5);
    expect(recoveryNeeded(5.5)).toBeCloseTo(6);
    // 5,7 vai pro histórico como 5,5: precisa de 6,0, não 5,8.
    expect(recoveryNeeded(5.7)).toBeCloseTo(6);
  });
});

describe('mínimo da simulação', () => {
  test('preencher com o mínimo arredondado pra cima sempre chega em 5,75', async () => {
    const { ceilTenth } = await import('../features/grades/utils/format');
    for (const [weight, grade] of [
      [17, 5],
      [60, 9.581],
      [33, 2],
      [90, 6.1],
    ]) {
      const entries = [
        { key: 'a', weight, grade10: grade },
        { key: 'b', weight: 100 - weight, grade10: null },
      ];
      const base = simulateGrades(entries);
      if (base.alreadyPassed || base.impossible) continue;
      const filled = simulateGrades(entries, {
        overrides: { b: ceilTenth(base.neededOnRemaining!) },
      });
      expect(filled.earnedPoints).toBeGreaterThanOrEqual(PASSING_GRADE - 1e-9);
    }
  });
});

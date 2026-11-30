/** Catálogo de turmas: agrupamento da busca, resumo de horários e conversão para a grade. `bun test scripts/course-catalog.test.ts`. */
import { describe, expect, test } from 'bun:test';

import {
  groupOfferingsBySubject,
  offeringToSubject,
  summarizeOfferingSchedule,
  type CatalogOffering,
} from '../features/subjects/utils/catalog';

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const slot = (weekDay: number, startTime: string, endTime: string) => ({
  weekDay,
  startTime,
  endTime,
  center: 'CTC',
  room: 'CTC107',
});

const offering = (
  subjectCode: string,
  classGroup: string,
  schedule = [slot(1, '08:20', '09:10')]
): CatalogOffering => ({
  subjectCode,
  classGroup,
  subjectName: `Disciplina ${subjectCode}`,
  weeklyClassCount: schedule.length,
  professors: ['Fulana de Tal'],
  schedule,
});

describe('summarizeOfferingSchedule', () => {
  test('junta aulas seguidas, inclusive por cima do intervalo das 10:00', () => {
    const schedule = [
      slot(3, '15:10', '16:00'),
      slot(1, '09:10', '10:00'),
      slot(1, '10:10', '11:00'),
      slot(3, '16:20', '17:10'),
      slot(1, '11:00', '11:50'),
    ];
    expect(summarizeOfferingSchedule(schedule, WEEKDAYS)).toBe('Seg 09:10–11:50 · Qua 15:10–17:10');
  });

  test('manhã e tarde no mesmo dia são blocos separados', () => {
    const schedule = [slot(2, '11:00', '11:50'), slot(2, '13:30', '14:20')];
    expect(summarizeOfferingSchedule(schedule, WEEKDAYS)).toBe('Ter 11:00–11:50 · Ter 13:30–14:20');
  });

  test('sem horário', () => {
    expect(summarizeOfferingSchedule([], WEEKDAYS)).toBe('');
  });
});

describe('groupOfferingsBySubject', () => {
  test('uma entrada por disciplina, na ordem da busca', () => {
    const groups = groupOfferingsBySubject([
      offering('MTM3101', '01208A'),
      offering('INE5402', '01208A'),
      offering('MTM3101', '01208B'),
    ]);
    expect(groups.map((g) => [g.code, g.offerings.length])).toEqual([
      ['MTM3101', 2],
      ['INE5402', 1],
    ]);
  });
});

describe('offeringToSubject', () => {
  test('mesmo formato da disciplina importada do CAGR', () => {
    const source = offering('INE5402', '01208B', [
      slot(1, '13:30', '14:20'),
      slot(1, '14:20', '15:10'),
    ]);
    const subject = offeringToSubject(source);
    expect(subject).toEqual({
      id: 'INE5402',
      name: 'Disciplina INE5402',
      code: 'INE5402',
      classGroup: '01208B',
      weeklyClassCount: 2,
      absences: [],
      professors: ['Fulana de Tal'],
      schedule: source.schedule,
    });
    // Cópia: editar a grade não mexe no resultado da query.
    expect(subject.schedule[0]).not.toBe(source.schedule[0]);
  });

  test('turma sem horário conta ao menos uma aula', () => {
    expect(
      offeringToSubject({ ...offering('ZZD0050', '99012', []), weeklyClassCount: 0 })
        .weeklyClassCount
    ).toBe(1);
  });
});

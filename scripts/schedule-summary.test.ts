import { describe, expect, test } from 'bun:test';
import { summarizeSchedule } from '../features/subjects/utils/schedule-summary';
import type { SubjectTime } from '../types';

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const slot = (weekDay: number, startTime: string, endTime: string): SubjectTime => ({
  weekDay,
  startTime,
  endTime,
  center: 'CTC',
  room: '101',
});

describe('summarizeSchedule', () => {
  test('keeps the first start of each day, in week order', () => {
    expect(
      summarizeSchedule(
        [slot(3, '11:00', '11:50'), slot(3, '10:10', '11:00'), slot(1, '08:20', '09:10')],
        WEEKDAYS
      )
    ).toBe('Seg 08:20 · Qua 10:10');
  });

  test('returns an empty string without class times', () => {
    expect(summarizeSchedule([], WEEKDAYS)).toBe('');
  });

  test('skips slots with a weekday out of range', () => {
    expect(summarizeSchedule([slot(9, '08:20', '09:10')], WEEKDAYS)).toBe('');
  });
});

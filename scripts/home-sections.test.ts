import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_HOME_SECTIONS,
  resolveHomeLayouts,
  resolveHomeSections,
} from '../features/home/utils/home-sections';
import { moveItem } from '../utils/move-item';
import { getWeekToShow } from '../features/home/utils/class-days';

describe('resolveHomeSections', () => {
  test('falls back to the default order when nothing was saved', () => {
    expect(resolveHomeSections(null)).toEqual([...DEFAULT_HOME_SECTIONS]);
    expect(resolveHomeSections(undefined)).toEqual([...DEFAULT_HOME_SECTIONS]);
  });

  test('keeps the saved order', () => {
    const saved = ['events', 'community', 'classes', 'menu'];
    expect(resolveHomeSections(saved)).toEqual(saved as never);
  });

  test('appends sections missing from an older save', () => {
    expect(resolveHomeSections(['events', 'classes'])).toEqual([
      'events',
      'classes',
      'menu',
      'community',
    ]);
  });

  test('drops unknown and repeated sections', () => {
    expect(resolveHomeSections(['removed', 'menu', 'menu', 'classes'])).toEqual([
      'menu',
      'classes',
      'events',
      'community',
    ]);
  });
});

describe('moveItem', () => {
  const items = ['a', 'b', 'c', 'd'];

  test('moves down and up, shifting the others', () => {
    expect(moveItem(items, 'a', 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(items, 'd', 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveItem(items, 'b', 3)).toEqual(['a', 'c', 'd', 'b']);
  });

  test('does not change the original list', () => {
    moveItem(items, 'a', 3);
    expect(items).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('resolveHomeLayouts', () => {
  test('uses the first layout of each section by default', () => {
    expect(resolveHomeLayouts(null)).toEqual({
      classes: 'day',
      menu: 'dish',
      events: 'large',
      community: 'details',
    });
  });

  test('keeps valid choices and ignores unknown ones', () => {
    expect(resolveHomeLayouts({ events: 'list', menu: 'removed' })).toEqual({
      classes: 'day',
      menu: 'dish',
      events: 'list',
      community: 'details',
    });
  });
});

describe('getWeekToShow', () => {
  const key = (date: Date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-');

  test('shows the current week from monday to friday', () => {
    expect(key(getWeekToShow(new Date(2026, 11, 14, 8), false))).toBe('2026-12-14');
    expect(key(getWeekToShow(new Date(2026, 11, 18, 23), false))).toBe('2026-12-14');
  });

  test('keeps saturday in the current week while there are classes left', () => {
    expect(key(getWeekToShow(new Date(2026, 11, 19, 8), true))).toBe('2026-12-14');
    expect(key(getWeekToShow(new Date(2026, 11, 19, 14), false))).toBe('2026-12-21');
  });

  test('jumps to the next week on sunday, across years', () => {
    expect(key(getWeekToShow(new Date(2026, 11, 27, 10), false))).toBe('2026-12-28');
    expect(key(getWeekToShow(new Date(2027, 0, 3, 10), false))).toBe('2027-1-4');
  });
});

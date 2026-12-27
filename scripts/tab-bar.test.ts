import { describe, expect, test } from 'bun:test';
import {
  ALL_TABS,
  canAddTab,
  canRemoveTab,
  DEFAULT_TABS,
  isRootLaunch,
  MAX_TABS,
  MIN_TABS,
  resolveMainTab,
  resolveTabs,
} from '../features/tab-bar/utils/tabs';

describe('resolveTabs', () => {
  test('falls back to the default bar when nothing valid was saved', () => {
    expect(resolveTabs(null)).toEqual([...DEFAULT_TABS]);
    expect(resolveTabs([])).toEqual([...DEFAULT_TABS]);
    expect(resolveTabs(['chat', 'grades'])).toEqual([...DEFAULT_TABS]);
  });

  test('keeps the saved tabs and order', () => {
    expect(resolveTabs(['menu', 'home', 'subjects'])).toEqual(['menu', 'home', 'subjects']);
  });

  test('drops unknown and repeated tabs', () => {
    expect(resolveTabs(['map', 'chat', 'home', 'map'])).toEqual(['map', 'home']);
  });

  test('puts home back when it is missing', () => {
    expect(resolveTabs(['map', 'menu'])).toEqual(['home', 'map', 'menu']);
  });

  test('never goes below the minimum', () => {
    expect(resolveTabs(['home'])).toEqual(['home', 'calendar']);
    expect(resolveTabs(['menu'])).toEqual(['home', 'menu']);
  });

  test('never goes above the maximum and never cuts home', () => {
    expect(resolveTabs(ALL_TABS)).toEqual([...DEFAULT_TABS]);
    expect(resolveTabs(['map', 'menu', 'events', 'subjects', 'community', 'home'])).toEqual([
      'map',
      'menu',
      'events',
      'subjects',
      'home',
    ]);
  });

  test('every subset of tabs resolves to a drawable bar', () => {
    for (let mask = 0; mask < 1 << ALL_TABS.length; mask++) {
      const subset = ALL_TABS.filter((_, i) => mask & (1 << i)).reverse();
      const tabs = resolveTabs(subset);
      expect(tabs).toContain('home');
      expect(tabs.length).toBeGreaterThanOrEqual(MIN_TABS);
      expect(tabs.length).toBeLessThanOrEqual(MAX_TABS);
      expect(new Set(tabs).size).toBe(tabs.length);
      // Estável: resolver de novo não muda nada.
      expect(resolveTabs(tabs)).toEqual(tabs);
    }
  });
});

describe('resolveMainTab', () => {
  test('keeps the chosen tab while it is in the bar', () => {
    expect(resolveMainTab('map', ['home', 'map'])).toBe('map');
  });

  test('goes back to home when the chosen tab left the bar', () => {
    expect(resolveMainTab('map', ['calendar', 'home'])).toBe('home');
    expect(resolveMainTab(null, ['calendar', 'home'])).toBe('home');
    expect(resolveMainTab('chat', ['calendar', 'home'])).toBe('home');
  });
});

describe('limits', () => {
  test('home and the last two tabs cannot be removed', () => {
    expect(canRemoveTab('home', DEFAULT_TABS)).toBe(false);
    expect(canRemoveTab('map', DEFAULT_TABS)).toBe(true);
    expect(canRemoveTab('map', ['home', 'map'])).toBe(false);
  });

  test('a full bar takes no more tabs', () => {
    expect(canAddTab(DEFAULT_TABS)).toBe(false);
    expect(canAddTab(['home', 'map'])).toBe(true);
  });
});

describe('isRootLaunch', () => {
  test('launches without a destination', () => {
    expect(isRootLaunch('nossa-ufsc://')).toBe(true);
    expect(isRootLaunch('nossa-ufsc:///')).toBe(true);
    expect(isRootLaunch('/')).toBe(true);
    expect(
      isRootLaunch('nossa-ufsc://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081')
    ).toBe(true);
  });

  test('links to a screen are left alone', () => {
    expect(isRootLaunch('nossa-ufsc://menu')).toBe(false);
    expect(isRootLaunch('nossa-ufsc://onboarding?code=1')).toBe(false);
    expect(isRootLaunch('/post/abc?comment=1')).toBe(false);
  });
});

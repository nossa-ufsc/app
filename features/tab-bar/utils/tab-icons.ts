import type { Ionicons } from '@expo/vector-icons';

import type { AppTab } from '@/types';

/** `sf` desenha a barra no iOS; `ionicon`, a barra no Android e as telas do app. */
export const TAB_ICONS = {
  home: { sf: { default: 'house', selected: 'house.fill' }, ionicon: 'home' },
  calendar: { sf: 'calendar', ionicon: 'calendar' },
  map: { sf: { default: 'map', selected: 'map.fill' }, ionicon: 'map' },
  community: {
    sf: {
      default: 'bubble.left.and.bubble.right',
      selected: 'bubble.left.and.bubble.right.fill',
    },
    ionicon: 'chatbubbles',
  },
  events: { sf: 'mappin.and.ellipse', ionicon: 'location' },
  menu: { sf: 'fork.knife', ionicon: 'restaurant' },
  subjects: { sf: { default: 'book', selected: 'book.fill' }, ionicon: 'book' },
} as const satisfies Record<AppTab, { sf: unknown; ionicon: keyof typeof Ionicons.glyphMap }>;

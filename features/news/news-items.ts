import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { ComponentProps } from 'react';

export interface NewsItem {
  /** Stable id used to track whether the user has seen this item. Never reuse. */
  id: string;
  icon: ComponentProps<typeof MaterialCommunityIcons>['name'];
  title: string;
  description: string;
  /** Optional external URL surfaced as a tappable link on the slide. */
  link?: {
    label: string;
    url: string;
  };
}

// Add a new entry (with a fresh `id`) to announce a feature. Items are shown once
// per person, oldest-first; already-seen items are skipped automatically.
export const NEWS_ITEMS: NewsItem[] = [];

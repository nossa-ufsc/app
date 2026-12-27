import type { HomeLayouts, HomeSection } from '@/types';

/** Ordem de quem nunca mexeu na tela inicial. */
export const DEFAULT_HOME_SECTIONS: readonly HomeSection[] = [
  'classes',
  'menu',
  'events',
  'community',
];

export const HOME_SECTION_LABELS = {
  classes: 'homeHub.classes',
  menu: 'tabs.menu',
  events: 'tabs.events',
  community: 'tabs.community',
} as const satisfies Record<HomeSection, string>;

export const isHomeSection = (id: string): id is HomeSection =>
  (DEFAULT_HOME_SECTIONS as readonly string[]).includes(id);

/**
 * Ordem salva no aparelho → ordem que dá para desenhar: tira o que não existe mais (ou veio
 * repetido) e põe as seções lançadas depois no fim, sem mexer no que a pessoa escolheu.
 */
export const resolveHomeSections = (saved: readonly string[] | null | undefined): HomeSection[] => {
  const known = [...new Set(saved ?? [])].filter(isHomeSection);
  return [...known, ...DEFAULT_HOME_SECTIONS.filter((id) => !known.includes(id))];
};

/** Layouts de cada seção, na ordem em que aparecem na escolha. O primeiro é o padrão. */
export const HOME_LAYOUTS: { readonly [S in HomeSection]: readonly HomeLayouts[S][] } = {
  classes: ['day', 'next', 'week'],
  menu: ['dish', 'full', 'days'],
  events: ['large', 'small', 'list'],
  community: ['details', 'titles'],
};

/** Layout salvo → layout que esta versão sabe desenhar; ausente ou desconhecido vira o padrão. */
export const resolveHomeLayouts = (
  saved: Partial<Record<HomeSection, string>> | null | undefined
): HomeLayouts => {
  const pick = <S extends HomeSection>(section: S): HomeLayouts[S] => {
    const options = HOME_LAYOUTS[section];
    return options.find((option) => option === saved?.[section]) ?? options[0];
  };
  return {
    classes: pick('classes'),
    menu: pick('menu'),
    events: pick('events'),
    community: pick('community'),
  };
};

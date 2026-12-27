import type { AppTab } from '@/types';

export const ALL_TABS: readonly AppTab[] = [
  'home',
  'calendar',
  'map',
  'community',
  'events',
  'menu',
  'subjects',
];

/** Barra de quem nunca mexeu nela. */
export const DEFAULT_TABS: readonly AppTab[] = ['home', 'calendar', 'map', 'community', 'events'];

/**
 * Sempre na barra (em qualquer posição): é por ela que se chega às Configurações, ao perfil e aos
 * avisos de troca de semestre, e sobra um destino certo para voltar.
 */
export const FIXED_TAB: AppTab = 'home';

export const MIN_TABS = 2;
/** Limite do sistema: no iPhone, da sexta em diante vira "Mais"; o Android nem desenha. */
export const MAX_TABS = 5;

export const TAB_LABELS = {
  home: 'tabs.home',
  calendar: 'tabs.calendar',
  map: 'tabs.map',
  community: 'tabs.community',
  events: 'tabs.events',
  menu: 'tabs.menuShort',
  subjects: 'tabs.subjects',
} as const satisfies Record<AppTab, string>;

/** Rota de cada aba dentro de `app/(app)/(tabs)`. */
export const TAB_ROUTES = {
  home: '/(app)/(tabs)/(home)',
  calendar: '/(app)/(tabs)/(calendar)/calendar',
  map: '/(app)/(tabs)/(map)/map',
  community: '/(app)/(tabs)/(community)/community',
  events: '/(app)/(tabs)/(events)/events',
  menu: '/(app)/(tabs)/(menu)/menu-tab',
  subjects: '/(app)/(tabs)/(subjects)/subjects',
} as const satisfies Record<AppTab, string>;

/** Nome do grupo de rotas da aba, como o navegador de abas a conhece. */
export const tabRouteName = (tab: AppTab) => `(${tab})`;

const isTab = (id: string): id is AppTab => (ALL_TABS as readonly string[]).includes(id);

/**
 * Abas salvas no aparelho → abas que dá para desenhar. O que está salvo pode vir de outra versão
 * do app: some o que não existe mais ou se repete, e a barra nunca sai dos limites.
 */
export const resolveTabs = (saved: readonly string[] | null | undefined): AppTab[] => {
  const known = [...new Set(saved ?? [])].filter(isTab);
  if (known.length === 0) return [...DEFAULT_TABS];
  const withFixed = known.includes(FIXED_TAB) ? known : [FIXED_TAB, ...known];
  // Corta do fim, sem nunca cortar a fixa.
  const kept = withFixed.filter((id) => id !== FIXED_TAB).slice(0, MAX_TABS - 1);
  const fitting = withFixed.filter((id) => id === FIXED_TAB || kept.includes(id));
  const missing = DEFAULT_TABS.filter((id) => !fitting.includes(id));
  return [...fitting, ...missing.slice(0, Math.max(0, MIN_TABS - fitting.length))];
};

/** Aba que abre com o app. Se a escolhida saiu da barra, volta a ser a fixa. */
export const resolveMainTab = (saved: string | null | undefined, tabs: readonly AppTab[]): AppTab =>
  tabs.find((id) => id === saved) ?? FIXED_TAB;

export const canRemoveTab = (tab: AppTab, tabs: readonly AppTab[]) =>
  tab !== FIXED_TAB && tabs.length > MIN_TABS;

export const canAddTab = (tabs: readonly AppTab[]) => tabs.length < MAX_TABS;

/**
 * O app foi aberto pelo ícone (ou por um link sem destino), e não por um link para uma tela?
 * Em desenvolvimento, o dev client abre o app com uma URL própria.
 */
export const isRootLaunch = (url: string) => {
  const withoutScheme = url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  const path = withoutScheme.split(/[?#]/, 1)[0].replace(/^\/+|\/+$/g, '');
  return path === '' || path === 'expo-development-client';
};

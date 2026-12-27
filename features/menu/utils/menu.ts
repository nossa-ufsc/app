import { Menu, MenuCategory, MenuDish, MenuItem, MenuMeal } from '@/types';

const parseBrazilianDate = (date: string | null): Date | null => {
  if (!date) return null;

  const [day, month, year] = date.split('/').map(Number);
  return new Date(year ?? new Date().getFullYear(), month - 1, day);
};

export const isMenuOutdated = (menu: Menu): boolean => {
  if (!menu || !('cardapio' in menu) || !Array.isArray(menu.cardapio)) {
    return false;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const endDate = parseBrazilianDate(menu.diaFinal);
  if (!endDate) return false;

  return today > endDate;
};

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/** Posição do dia no cardápio (segunda = 0 … domingo = 6). */
const weekPosition = (weekDay: number) => (weekDay === 0 ? 6 : weekDay - 1);

/**
 * Casa pela `data` do item: a semana do cardápio nem sempre é a do aparelho (domingo à
 * noite "amanhã" já é outra semana).
 */
export const getMenuForDay = (
  menu: Menu,
  date: Date,
  { allowOutdated = false }: { allowOutdated?: boolean } = {}
): MenuItem | null => {
  if (!menu || !('cardapio' in menu) || !Array.isArray(menu.cardapio)) {
    return null;
  }

  const outdated = isMenuOutdated(menu);
  if (outdated && !allowOutdated) return null;

  const items = menu.cardapio;
  const dated = items.map((item) => ({ item, day: parseBrazilianDate(item.data ?? null) }));
  const hasDates = dated.some((d) => d.day);

  if (hasDates && !outdated) {
    return dated.find((d) => d.day && sameDay(d.day, date))?.item ?? null;
  }
  if (hasDates) {
    const sameWeekDay = dated.find((d) => d.day?.getDay() === date.getDay());
    if (sameWeekDay) return sameWeekDay.item;
  }
  return items[weekPosition(date.getDay())] ?? null;
};

/**
 * Data de `weekDay` na semana ATUAL (Seg→Dom), a mesma que o seletor de dias mostra.
 * Não usa a semana do cardápio: quando o RU já publicou a semana que vem, "sexta 27"
 * mostrava a sexta seguinte.
 */
export const dateForMenuWeekDay = (weekDay: number, now = new Date()) =>
  new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - weekPosition(now.getDay()) + weekPosition(weekDay)
  );

export const hasImageMenu = (menu: Menu): boolean => {
  return !!(menu && 'cardapio' in menu && 'url_imagem' in menu.cardapio);
};

export const formatMenuItem = (item: string): string => {
  if (!item) return '';

  let formatted = item
    .replace(/^COMPLEMENTO ALMOÇO:\s*/i, '')
    .replace(/^COMPLEMENTO:\s*/i, '')
    .replace(/^CARNE JANTA:\s*/i, '')
    .replace(/^CARNE ALMOÇO:\s*/i, '')
    .replace(/^CARNE:\s*/i, '');

  formatted = formatted.replace(/\//g, ',');

  formatted = formatted
    .toLowerCase()
    .split(' ')
    .map((word) => {
      if (word.length === 0) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');

  return formatted;
};

export const MENU_CATEGORY_ORDER: MenuCategory[] = [
  'carne',
  'vegetariano',
  'guarnicao',
  'base',
  'salada',
  'molho',
  'sobremesa',
  'outro',
];

const ACRONYMS = new Set(['pts', 'ptn', 'ru']);

export const formatDishName = (name: string): string => {
  const trimmed = name.trim().replace(/\s+/g, ' ').replace(/ \)/g, ')');
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  const withAcronyms = lower
    .split(' ')
    .map((w) => (ACRONYMS.has(w) ? w.toUpperCase() : w))
    .join(' ');
  return withAcronyms.charAt(0).toUpperCase() + withAcronyms.slice(1);
};

export const dayHasMealSplit = (dishes: MenuDish[]): boolean =>
  dishes.some((d) => d.refeicao !== undefined);

export const defaultMeal = (now: Date = new Date()): MenuMeal =>
  now.getHours() < 14 || (now.getHours() === 14 && now.getMinutes() < 30) ? 'almoco' : 'jantar';

export const filterDishesByMeal = (dishes: MenuDish[], meal: MenuMeal | null): MenuDish[] =>
  meal ? dishes.filter((d) => !d.refeicao || d.refeicao === meal) : dishes;

/** Joinville marca dias sem refeição com um item "SEM ATENDIMENTO", às vezes junto dos pratos. */
const CLOSED_DAY = /sem atendimento/i;

export const isClosedMenuDay = (day: Pick<MenuItem, 'itens' | 'pratos'>): boolean =>
  (day.pratos ?? []).some((dish) => CLOSED_DAY.test(dish.nome)) ||
  (day.itens ?? []).some((item) => CLOSED_DAY.test(item));

const lowerFirst = (name: string) =>
  // Sigla no começo ("PTS refogada") continua sigla.
  /^\p{Lu}{2}/u.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1);

/** "Arroz parboilizado, arroz integral e feijão carioca". */
export const joinDishNames = (dishes: MenuDish[], and: string): string => {
  const names = dishes
    .map((dish) => formatDishName(dish.nome))
    .map((name, index) => (index === 0 ? name : lowerFirst(name)));
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1]}`;
};

export type MenuDaySummary =
  | { status: 'none' }
  /** O RU não abre nesse dia, mesmo que o cardápio traga pratos. */
  | { status: 'closedDay' }
  | {
      status: 'dishes';
      main: string;
      side?: string;
      vegetarian?: string;
      /** Tudo o que sai nessa refeição; vazio no cardápio antigo, que só tem texto. */
      dishes: MenuDish[];
    };

/** O que a home mostra de um dia do cardápio, para uma refeição. */
export const summarizeMenuDay = (day: MenuItem | null, meal: MenuMeal): MenuDaySummary => {
  if (!day) return { status: 'none' };
  if (isClosedMenuDay(day)) return { status: 'closedDay' };
  if (day.pratos?.length) {
    const dishes = filterDishesByMeal(day.pratos, meal);
    const pick = (category: MenuCategory) => {
      const dish = dishes.find((d) => d.categoria === category);
      return dish ? formatDishName(dish.nome) : undefined;
    };
    // Sem carne (RUs só vegetarianos), a opção vegetariana vira o prato principal.
    const meat = pick('carne');
    const vegetarian = pick('vegetariano');
    const main = meat ?? vegetarian;
    if (!main) return { status: 'none' };
    return {
      status: 'dishes',
      main,
      side: pick('guarnicao'),
      vegetarian: meat ? vegetarian : undefined,
      dishes,
    };
  }
  const main = day.itens?.[0] ? formatMenuItem(day.itens[0]) : '';
  return main ? { status: 'dishes', main, dishes: [] } : { status: 'none' };
};

export interface MenuSection {
  category: MenuCategory;
  dishes: MenuDish[];
}

export const groupDishesByCategory = (dishes: MenuDish[]): MenuSection[] =>
  MENU_CATEGORY_ORDER.map((category) => ({
    category,
    dishes: dishes.filter((d) => d.categoria === category),
  })).filter((s) => s.dishes.length > 0);

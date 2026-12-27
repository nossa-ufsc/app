import { describe, expect, test } from 'bun:test';
import { joinDishNames, summarizeMenuDay } from '../features/menu/utils/menu';
import type { MenuDish, MenuItem } from '../types';

const dish = (categoria: MenuDish['categoria'], nome: string, refeicao?: MenuDish['refeicao']) =>
  ({ categoria, nome, refeicao }) as MenuDish;

const day = (pratos: MenuDish[], itens: string[] = []): MenuItem => ({
  dia: 'QUINTA',
  data: '17/12/2026',
  itens,
  pratos,
});

describe('summarizeMenuDay', () => {
  test('treats a day marked as closed as closed even when it lists dishes', () => {
    const closed = day([
      dish('outro', 'SEM ATENDIMENTO'),
      dish('vegetariano', 'Feijão branco'),
      dish('carne', 'Linguiça Toscana'),
    ]);
    expect(summarizeMenuDay(closed, 'almoco')).toEqual({ status: 'closedDay' });
    expect(summarizeMenuDay(day([], ['SEM ATENDIMENTO']), 'almoco')).toEqual({
      status: 'closedDay',
    });
  });

  test('picks main, side and vegetarian option', () => {
    const summary = summarizeMenuDay(
      day([
        dish('vegetariano', 'PTS REFOGADA'),
        dish('carne', 'FRANGO ASSADO'),
        dish('guarnicao', 'PURÊ DE BATATA'),
      ]),
      'almoco'
    );
    expect(summary).toMatchObject({
      status: 'dishes',
      main: 'Frango assado',
      side: 'Purê de batata',
      vegetarian: 'PTS refogada',
    });
  });

  test('promotes the vegetarian option when there is no meat', () => {
    const summary = summarizeMenuDay(day([dish('vegetariano', 'Lentilha')]), 'almoco');
    expect(summary).toMatchObject({ main: 'Lentilha', vegetarian: undefined });
  });

  test('filters by meal and reports nothing when the meal has no main dish', () => {
    const lunchOnly = day([dish('carne', 'Bife', 'almoco')]);
    expect(summarizeMenuDay(lunchOnly, 'almoco').status).toBe('dishes');
    expect(summarizeMenuDay(lunchOnly, 'jantar').status).toBe('none');
    expect(summarizeMenuDay(day([dish('salada', 'Alface')]), 'almoco').status).toBe('none');
    expect(summarizeMenuDay(null, 'almoco').status).toBe('none');
  });

  test('reads old menus that only have text', () => {
    expect(summarizeMenuDay(day([], ['ARROZ', 'CARNE: BIFE']), 'almoco')).toEqual({
      status: 'dishes',
      main: 'Arroz',
      dishes: [],
    });
  });
});

describe('joinDishNames', () => {
  test('joins as a sentence, keeping acronyms', () => {
    expect(joinDishNames([], 'e')).toBe('');
    expect(joinDishNames([dish('base', 'ARROZ')], 'e')).toBe('Arroz');
    expect(
      joinDishNames(
        [dish('base', 'ARROZ BRANCO'), dish('base', 'ARROZ INTEGRAL'), dish('base', 'PTS')],
        'e'
      )
    ).toBe('Arroz branco, arroz integral e PTS');
  });
});

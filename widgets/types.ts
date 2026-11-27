/**
 * Contrato entre o app e os widgets. Tudo aqui precisa ser serializável:
 * os layouts rodam num runtime JS separado (extensão iOS / Glance no Android)
 * e não podem importar código do app, então textos traduzidos vêm por props.
 */

export interface WidgetClass {
  name: string;
  code: string;
  /** "CTC · INE 101" */
  place: string;
  /** "08:20" */
  start: string;
  end: string;
}

export interface ScheduleWidgetProps {
  /** Índice 0 = domingo (igual a `Date#getDay`). Aulas já agrupadas em blocos. */
  week: WidgetClass[][];
  /** Datas "YYYY-MM-DD" locais. Ausente = sem calendário oficial, vale só o dia da semana. */
  classDays?: { start: string; end: string; skip: string[] };
  hasSubjects: boolean;
  labels: {
    /** Abreviações dos dias, índice 0 = domingo. */
    weekdays: string[];
    noClassesToday: string;
    doneForToday: string;
    noSubjects: string;
    now: string;
  };
}

/** Uma refeição resumida: o prato do dia, a opção vegetariana e a guarnição. */
export interface WidgetMeal {
  main?: string;
  vegetarian?: string;
  side?: string;
}

export interface WidgetMenuDay {
  /** "YYYY-MM-DD" no fuso local. */
  date: string;
  lunch: WidgetMeal;
  dinner: WidgetMeal;
}

export interface MenuWidgetProps {
  /** "RU Trindade" */
  restaurant: string;
  days: WidgetMenuDay[];
  labels: {
    lunch: string;
    dinner: string;
    /** "amanhã", usado como "Almoço · amanhã". */
    tomorrow: string;
    vegetarian: string;
    noMenu: string;
    chooseRestaurant: string;
  };
}

import { create } from 'zustand';

interface CalendarState {
  isExpanded: boolean;
  isMonthPickerOpen: boolean;
  selectedDay: Date;
  currentDate: Date;
  setIsExpanded: (isExpanded: boolean) => void;
  setMonthPickerOpen: (isOpen: boolean) => void;
  setSelectedDay: (day: Date) => void;
  setCurrentDate: (date: Date) => void;
  setDayAndCurrent: (day: Date) => void;
  /** Abre o mês e seleciona hoje (se for o mês atual) ou o dia 1. */
  jumpToMonth: (year: number, month: number) => void;
  goToToday: () => void;
}

/** Hoje, se cair no mês pedido; senão o dia 1 (com a hora de agora, como o toque num dia). */
export const getMonthAnchor = (year: number, month: number): Date => {
  const now = new Date();
  if (now.getFullYear() === year && now.getMonth() === month) return now;
  const day = new Date(now);
  day.setFullYear(year, month, 1);
  return day;
};

export const useCalendarState = create<CalendarState>((set) => ({
  isExpanded: false,
  isMonthPickerOpen: false,
  selectedDay: new Date(),
  currentDate: new Date(),
  setIsExpanded: (isExpanded) =>
    set((state) => (isExpanded ? { isExpanded } : { isExpanded, currentDate: state.selectedDay })),
  setMonthPickerOpen: (isMonthPickerOpen) => set({ isMonthPickerOpen }),
  setSelectedDay: (selectedDay) =>
    set((state) =>
      state.isExpanded ? { selectedDay } : { selectedDay, currentDate: selectedDay }
    ),
  setCurrentDate: (currentDate) => set({ currentDate }),
  setDayAndCurrent: (day) => set({ selectedDay: day, currentDate: day }),
  jumpToMonth: (year, month) => {
    const day = getMonthAnchor(year, month);
    set({ selectedDay: day, currentDate: day, isExpanded: true });
  },
  goToToday: () => {
    const now = new Date();
    set({ selectedDay: now, currentDate: now });
  },
}));

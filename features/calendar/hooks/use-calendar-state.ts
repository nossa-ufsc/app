import { create } from 'zustand';

interface CalendarState {
  isExpanded: boolean;
  selectedDay: Date;
  currentDate: Date;
  setIsExpanded: (isExpanded: boolean) => void;
  setSelectedDay: (day: Date) => void;
  setCurrentDate: (date: Date) => void;
  setDayAndCurrent: (day: Date) => void;
}

export const useCalendarState = create<CalendarState>((set) => ({
  isExpanded: false,
  selectedDay: new Date(),
  currentDate: new Date(),
  setIsExpanded: (isExpanded) =>
    set((state) => (isExpanded ? { isExpanded } : { isExpanded, currentDate: state.selectedDay })),
  setSelectedDay: (selectedDay) =>
    set((state) =>
      state.isExpanded ? { selectedDay } : { selectedDay, currentDate: selectedDay }
    ),
  setCurrentDate: (currentDate) => set({ currentDate }),
  setDayAndCurrent: (day) => set({ selectedDay: day, currentDate: day }),
}));

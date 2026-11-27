import { AppState } from 'react-native';
import { create } from 'zustand';
import { MenuMeal } from '@/types';
import { defaultMeal } from '../utils/menu';

interface MenuState {
  selectedDay: number;
  setSelectedDay: (day: number) => void;
  selectedMeal: MenuMeal;
  setSelectedMeal: (meal: MenuMeal) => void;
  /** Dia (toDateString) em que `selectedDay` foi inicializado. */
  today: string;
  syncToday: () => void;
}

export const useMenuStore = create<MenuState>()((set, get) => ({
  selectedDay: new Date().getDay(),
  setSelectedDay: (day: number) => set({ selectedDay: day }),
  selectedMeal: defaultMeal(),
  setSelectedMeal: (meal: MenuMeal) => set({ selectedMeal: meal }),
  today: new Date().toDateString(),
  syncToday: () => {
    const now = new Date();
    if (get().today === now.toDateString()) return;
    set({ today: now.toDateString(), selectedDay: now.getDay(), selectedMeal: defaultMeal(now) });
  },
}));

AppState.addEventListener('change', (state) => {
  if (state === 'active') useMenuStore.getState().syncToday();
});

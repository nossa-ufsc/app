import { create } from 'zustand';

export type AgendaMode = 'schedule' | 'calendar';

interface AgendaModeState {
  mode: AgendaMode;
  toggle: () => void;
}

export const useAgendaModeStore = create<AgendaModeState>((set) => ({
  mode: 'schedule',
  toggle: () => set((state) => ({ mode: state.mode === 'schedule' ? 'calendar' : 'schedule' })),
}));

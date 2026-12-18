import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { MMKV } from 'react-native-mmkv';

const storage = new MMKV({ id: 'community-ui' });
// Da antiga faixa "Suas salas" recolhível, que deu lugar ao escopo "Minhas turmas".
storage.delete('community.roomsCollapsed');

export type FeedScope = 'campus' | 'subjects';
export type FeedSort = 'hot' | 'new' | 'top';

/** Ordenações de cada escopo: "Top da semana" só existe no fórum do campus. */
export const SCOPE_SORTS: Record<FeedScope, FeedSort[]> = {
  campus: ['hot', 'new', 'top'],
  subjects: ['new', 'hot'],
};

interface FeedState {
  scope: FeedScope;
  sort: FeedSort;
  flair: string | undefined;
  /** Código da matéria que filtra "Minhas turmas" (uma sala só). */
  room: string | undefined;
  setScope: (scope: FeedScope) => void;
  setSort: (sort: FeedSort) => void;
  setFlair: (flair: string | undefined) => void;
  setRoom: (room: string | undefined) => void;
}

/**
 * Filtros do feed da Comunidade. Fica fora da tela porque o `+` do header (no layout)
 * abre o novo post no contexto que a pessoa está vendo. O escopo e a sala filtrada
 * sobrevivem entre aberturas do app; categoria e ordenação voltam ao padrão.
 */
export const useCommunityFeedStore = create<FeedState>()(
  persist(
    (set, get) => ({
      scope: 'campus',
      sort: 'hot',
      flair: undefined,
      room: undefined,
      setScope: (scope) => {
        if (scope === get().scope) return;
        const sort = get().sort;
        // Categorias mudam de um escopo para o outro; a ordenação só se não existir lá.
        set({ scope, flair: undefined, sort: SCOPE_SORTS[scope].includes(sort) ? sort : 'new' });
      },
      setSort: (sort) => set({ sort }),
      setFlair: (flair) => set({ flair }),
      setRoom: (room) => set({ room }),
    }),
    {
      name: 'community-feed',
      storage: createJSONStorage(() => ({
        getItem: (name) => storage.getString(name) ?? null,
        setItem: (name, value) => storage.set(name, value),
        removeItem: (name) => storage.delete(name),
      })),
      partialize: (state) => ({ scope: state.scope, room: state.room }),
    }
  )
);

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import apiClient from '@/lib/axios';

export interface TerminalOption {
  _id: string;
  name: string;
  isLinked: boolean;
}

export const loadTerminalsFromApi = async (storeId: string): Promise<TerminalOption[]> => {
  const response = await apiClient.get(`v1/terminals/getAll/${storeId}`)
  return response.data?.terminals ?? []
}

interface TerminalState {
  terminalId: string | null;
  terminals: TerminalOption[];
  terminalsLoading: boolean;
  terminalsLoadedStoreId: string | null;
  setTerminal: (terminalId: string) => void;
  clearTerminal: () => void;
  loadTerminals: (storeId: string) => Promise<void>;
}

export const useTerminalStore = create<TerminalState>()(
  persist(
    (set, get) => ({
      terminalId: null,
      terminals: [],
      terminalsLoading: false,
      terminalsLoadedStoreId: null,

      setTerminal: (terminalId: string) => set({ terminalId }),
      clearTerminal: () => set({ terminalId: null }),

      // Carga las terminales de una sucursal una sola vez por sucursal.
      loadTerminals: async (storeId: string) => {
        if (!storeId || get().terminalsLoadedStoreId === storeId) {
          return
        }

        set({ terminalsLoading: true })

        try {
          const terminals = await loadTerminalsFromApi(storeId)
          set({ terminals, terminalsLoading: false, terminalsLoadedStoreId: storeId })
        } catch (error) {
          console.error('Error al cargar terminales:', error)
          set({ terminals: [], terminalsLoading: false, terminalsLoadedStoreId: storeId })
        }
      },
    }),
    {
      name: 'config-terminal-gym',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ terminalId: state.terminalId }),
    }
  )
);
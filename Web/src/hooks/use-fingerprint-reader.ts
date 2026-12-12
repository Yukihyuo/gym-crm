import { useEffect } from "react"

import { useAuthStore } from "@/store/authStore"
import { useTerminalStore } from "@/store/terminalStore"

/**
 * Indica si la sucursal activa tiene al menos un lector de huellas vinculado
 * (terminal con `isLinked`). Es la fuente de verdad para decidir si el flujo de
 * registro de huella está disponible.
 */
export function useFingerprintReader() {
  const storeId = useAuthStore((state) => state.getActiveStoreId())
  const terminals = useTerminalStore((state) => state.terminals)
  const loading = useTerminalStore((state) => state.terminalsLoading)
  const loadTerminals = useTerminalStore((state) => state.loadTerminals)

  useEffect(() => {
    if (storeId) {
      void loadTerminals(storeId)
    }
  }, [loadTerminals, storeId])

  const hasReader = terminals.some((terminal) => terminal.isLinked)

  return { hasReader, loading, terminals }
}

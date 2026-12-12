import { useEffect, useState } from "react"
import { Fingerprint, MonitorSmartphone } from "lucide-react"

import { AccessResultDialog } from "../Clients/AccessResultDialog"
import { useAuthStore } from "@/store/authStore"
import { useSocketStore } from "@/store/socketStore"
import { useTerminalStore } from "@/store/terminalStore"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { AccessResultPayload } from "../Clients/accessResult"
import {
  isRenewableDenial,
  normalizeAccessResult,
  shouldOfferFingerprintEnrollment,
} from "../Clients/accessResult"
import { requestAccessByClientId } from "../Clients/clientAccessApi"
import { useFingerprintReader } from "@/hooks/use-fingerprint-reader"

export function ActiveTerminalSelector() {
  const activeStoreId = useAuthStore((state) => state.getActiveStoreId())
  const selectedTerminalId = useTerminalStore((state) => state.terminalId)
  const setTerminal = useTerminalStore((state) => state.setTerminal)
  const terminals = useTerminalStore((state) => state.terminals)
  const loading = useTerminalStore((state) => state.terminalsLoading)
  const loadTerminals = useTerminalStore((state) => state.loadTerminals)
  const socket = useSocketStore((state) => state.socket)
  const isConnected = useSocketStore((state) => state.isConnected)
  const joinTerminal = useSocketStore((state) => state.joinTerminal)
  const leaveTerminal = useSocketStore((state) => state.leaveTerminal)
  const onEventWithData = useSocketStore((state) => state.onEventWithData)
  const { hasReader } = useFingerprintReader()

  const [accessGranted, setAccessGranted] = useState(false)
  const [accessData, setAccessData] = useState<AccessResultPayload | null>(null)

  useEffect(() => {
    if (!activeStoreId) {
      return
    }

    void loadTerminals(activeStoreId)
  }, [activeStoreId, loadTerminals])

  // Si la sucursal tiene un único lector vinculado, se selecciona automáticamente.
  useEffect(() => {
    const linkedTerminals = terminals.filter((terminal) => terminal.isLinked)

    if (linkedTerminals.length === 1 && !selectedTerminalId) {
      setTerminal(linkedTerminals[0]._id)
    }
  }, [selectedTerminalId, setTerminal, terminals])

  useEffect(() => {
    if (!selectedTerminalId || !socket || !isConnected) {
      return
    }

    joinTerminal(selectedTerminalId)

    return () => {
      leaveTerminal(selectedTerminalId)
    }
  }, [isConnected, joinTerminal, leaveTerminal, selectedTerminalId, socket])

  useEffect(() => {
    if (!socket || !isConnected) {
      return
    }

    const offFingerprintMatched = onEventWithData<unknown>(
      "finger_print_matched",
      (payload) => {
        console.log("[ActiveTerminalSelector] finger_print_matched:", payload)
        setAccessData(normalizeAccessResult(payload))
        setAccessGranted(true)
      }
    )

    return () => {
      offFingerprintMatched()
    }
  }, [isConnected, onEventWithData, socket])

  useEffect(() => {
    // Un rechazo renovable o una oferta de huella esperan a que el empleado decida;
    // el resto se cierra solo.
    if (!accessGranted || isRenewableDenial(accessData) || shouldOfferFingerprintEnrollment(accessData, hasReader)) {
      return
    }

    const autoCloseTimeout = window.setTimeout(() => {
      setAccessGranted(false)
      setAccessData(null)
    }, 5000)

    return () => window.clearTimeout(autoCloseTimeout)
  }, [accessData, accessGranted, hasReader])

  const closeResponseModal = () => {
    setAccessGranted(false)
    setAccessData(null)
  }

  const registerAccessAfterRenewal = async (clientId: string) => {
    setAccessData(await requestAccessByClientId(clientId))
  }

  return (
    <div className="w-36 min-w-0 sm:w-64 sm:px-4">
      <Select
        value={selectedTerminalId ?? ""}
        onValueChange={(value) => setTerminal(value)}
        disabled={loading || !terminals.length}
      >
        <SelectTrigger className="w-full gap-2">
          <MonitorSmartphone className="size-4 shrink-0 text-muted-foreground" />
          <SelectValue
            placeholder={loading ? "Cargando terminales..." : "Selecciona una terminal"}
          />
        </SelectTrigger>
        <SelectContent>
          {terminals.map((terminal) => (
            <SelectItem key={terminal._id} value={terminal._id}>
              <span className="flex items-center gap-2">
                {terminal.name}
                {terminal.isLinked ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600">
                    <Fingerprint className="size-3.5" />
                    Lector
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">(sin lector)</span>
                )}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <AccessResultDialog
        open={accessGranted}
        data={accessData}
        onClose={closeResponseModal}
        onRenewed={registerAccessAfterRenewal}
      />
    </div>
  )
}
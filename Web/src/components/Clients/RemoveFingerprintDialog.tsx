import { useState } from "react"
import { Fingerprint } from "lucide-react"
import { toast } from "react-toastify"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import apiClient from "@/lib/axios"
import { API_ENDPOINTS } from "@/config/api"

interface RemoveFingerprintDialogProps {
  clientId: string
  clientLabel?: string
  onRemoved?: () => void
}

/**
 * Quita la huella de un socio con confirmación explícita, ya que afecta su
 * acceso futuro por lector.
 */
export default function RemoveFingerprintDialog({ clientId, clientLabel, onRemoved }: RemoveFingerprintDialogProps) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)

  const handleRemove = async () => {
    try {
      setLoading(true)
      await apiClient.delete(API_ENDPOINTS.CLIENTS.DELETE_FINGERPRINT(clientId))
      toast.success("Huella eliminada correctamente")
      setOpen(false)
      onRemoved?.()
    } catch (error) {
      console.error("Error al eliminar huella:", error)
      toast.error("Error al eliminar la huella")
    } finally {
      setLoading(false)
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <DropdownMenuItem
          onSelect={(event) => {
            event.preventDefault()
            setOpen(true)
          }}
        >
          <Fingerprint className="mr-2 h-4 w-4" />
          Quitar huella
        </DropdownMenuItem>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>¿Quitar la huella?</AlertDialogTitle>
          <AlertDialogDescription>
            {clientLabel ? `Se eliminará la huella de ${clientLabel}. ` : ""}
            El socio dejará de poder ingresar con el lector hasta que se registre una nueva.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={handleRemove} disabled={loading}>
            {loading ? "Quitando..." : "Quitar huella"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

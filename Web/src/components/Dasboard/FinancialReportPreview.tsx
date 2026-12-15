import { Download, ExternalLink, Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { downloadFinancialReport } from './financialReport'
import { FinancialReportPdfViewer } from './FinancialReportPdfViewer'

type PreviewReport = {
  blob: Blob
  url: string
  fileName: string
}

type FinancialReportPreviewProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  description: string
  loading: boolean
  error: string | null
  report: PreviewReport | null
}

export function FinancialReportPreview({
  open,
  onOpenChange,
  description,
  loading,
  error,
  report,
}: FinancialReportPreviewProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(90dvh,900px)] w-[calc(100%-1rem)] max-w-5xl flex-col gap-3 p-4 sm:p-6">
        <DialogHeader className="pr-8">
          <DialogTitle>Reporte financiero</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-hidden rounded-md border bg-muted/30">
          {loading && (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground" role="status">
              <Loader2 className="h-6 w-6 animate-spin" />
              Generando reporte financiero...
            </div>
          )}
          {error && (
            <div className="flex h-full items-center justify-center p-6 text-center text-sm text-destructive" role="alert">
              {error}
            </div>
          )}
          {report && <FinancialReportPdfViewer blob={report.blob} />}
        </div>

        <DialogFooter className="flex-row flex-wrap justify-end gap-2 sm:space-x-0">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cerrar</Button>
          {report && (
            <>
              <Button variant="outline" asChild>
                <a href={report.url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="mr-2 h-4 w-4" />
                  Abrir PDF
                </a>
              </Button>
              <Button onClick={() => downloadFinancialReport(report.url, report.fileName)}>
                <Download className="mr-2 h-4 w-4" />
                Descargar PDF
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

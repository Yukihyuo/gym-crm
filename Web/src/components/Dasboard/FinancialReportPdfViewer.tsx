import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'

export function FinancialReportPdfViewer({ blob }: { blob: Blob }) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null)
  const [pageNumber, setPageNumber] = useState(1)
  const [width, setWidth] = useState(0)
  const [rendering, setRendering] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    let active = true
    let destroy: (() => Promise<void>) | undefined

    async function loadDocument() {
      try {
        const [pdfjs, data] = await Promise.all([import('pdfjs-dist'), blob.arrayBuffer()])
        if (!active) return
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
        const task = pdfjs.getDocument({ data })
        destroy = () => task.destroy()
        const pdf = await task.promise
        if (active) setDocument(pdf)
      } catch (loadError) {
        if (!active) return
        console.error('Error al abrir el reporte financiero:', loadError)
        setError('No se pudo mostrar el PDF. Puedes abrirlo en otra pestaña o descargarlo.')
      }
    }

    void loadDocument()
    return () => {
      active = false
      if (destroy) void destroy()
    }
  }, [blob])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.max(0, Math.min(entry.contentRect.width - 24, 1000)))
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!document || !canvas || !width) return
    const pdfDocument = document
    let active = true
    let renderTask: RenderTask | undefined

    async function renderPage() {
      try {
        const page = await pdfDocument.getPage(pageNumber)
        if (!active || !canvas) return
        const scale = width / page.getViewport({ scale: 1 }).width
        const viewport = page.getViewport({ scale })
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2)
        const context = canvas.getContext('2d')
        if (!context) throw new Error('No se pudo crear el lienzo del PDF')
        canvas.width = Math.floor(viewport.width * pixelRatio)
        canvas.height = Math.floor(viewport.height * pixelRatio)
        canvas.style.width = `${viewport.width}px`
        canvas.style.height = `${viewport.height}px`
        renderTask = page.render({
          canvas,
          canvasContext: context,
          viewport,
          transform: [pixelRatio, 0, 0, pixelRatio, 0, 0],
        })
        await renderTask.promise
        if (active) setRendering(false)
      } catch (renderError) {
        if (!active) return
        console.error('Error al mostrar la página del reporte:', renderError)
        setError('No se pudo mostrar el PDF. Puedes abrirlo en otra pestaña o descargarlo.')
      }
    }

    void renderPage()
    return () => {
      active = false
      renderTask?.cancel()
    }
  }, [document, pageNumber, width])

  const changePage = (nextPage: number) => {
    setRendering(true)
    setPageNumber(nextPage)
    containerRef.current?.scrollTo({ top: 0 })
  }

  return (
    <div className="flex h-full flex-col">
      <div ref={containerRef} className="relative min-h-0 flex-1 overflow-auto bg-muted/50 p-3">
        {!error && rendering && (
          <div className="absolute inset-0 z-10 flex items-center justify-center gap-2 bg-background/80 text-sm text-muted-foreground" role="status">
            <Loader2 className="h-5 w-5 animate-spin" />
            Cargando página...
          </div>
        )}
        {error && <p className="p-4 text-center text-sm text-destructive" role="alert">{error}</p>}
        <canvas
          ref={canvasRef}
          aria-label={`Página ${pageNumber} del reporte financiero`}
          className={error ? 'hidden' : 'mx-auto bg-white shadow-sm'}
        />
      </div>
      {document && !error && (
        <nav className="flex items-center justify-center gap-3 border-t bg-background p-2" aria-label="Páginas del reporte">
          <Button variant="outline" size="icon" aria-label="Página anterior" disabled={pageNumber === 1 || rendering} onClick={() => changePage(pageNumber - 1)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-sm" aria-live="polite">Página {pageNumber} de {document.numPages}</span>
          <Button variant="outline" size="icon" aria-label="Página siguiente" disabled={pageNumber === document.numPages || rendering} onClick={() => changePage(pageNumber + 1)}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </nav>
      )}
    </div>
  )
}

import axios from 'axios'
import apiClient from '@/lib/axios'

export type FinancialReport = {
  blob: Blob
  fileName: string
}

export async function fetchFinancialReport(
  startDate: string,
  endDate: string,
  signal: AbortSignal
): Promise<FinancialReport> {
  const response = await apiClient.get<Blob>('/v1/documents/financial-report/download', {
    params: { startDate, endDate },
    responseType: 'blob',
    signal,
  })

  const contentDisposition = response.headers['content-disposition'] as string | undefined
  const fileName = contentDisposition?.match(/filename="?([^"]+)"?/)?.[1]

  return {
    blob: new Blob([response.data], { type: 'application/pdf' }),
    fileName: fileName || `reporte-financiero-${startDate}-${endDate}.pdf`,
  }
}

export async function financialReportError(error: unknown): Promise<string> {
  const fallback = 'No se pudo generar el reporte financiero. Inténtalo de nuevo.'
  if (!axios.isAxiosError(error)) return fallback

  const data: unknown = error.response?.data
  if (data instanceof Blob) {
    try {
      const parsed: unknown = JSON.parse(await data.text())
      if (typeof parsed === 'object' && parsed !== null && 'message' in parsed && typeof parsed.message === 'string') {
        return parsed.message
      }
    } catch {
      return fallback
    }
  }
  if (typeof data === 'object' && data !== null && 'message' in data && typeof data.message === 'string') {
    return data.message
  }
  return fallback
}

export function downloadFinancialReport(url: string, fileName: string) {
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
}

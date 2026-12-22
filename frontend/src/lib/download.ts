import type { ExportFormat } from '@/api/types'

export function exportFilename(query: string, createdAt: string, format: ExportFormat): string {
  const slug =
    query
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+/, '')
      .slice(0, 50)
      .replace(/-+$/, '') || 'leads'
  return `plainclue-${slug}-${createdAt.slice(0, 10)}.${format}`
}

export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  // Give the browser a moment to start reading before the URL is released.
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

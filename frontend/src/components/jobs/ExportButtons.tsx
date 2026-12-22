import { useMutation } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/api/endpoints'
import { errorMessage } from '@/api/errors'
import type { ExportFormat, Job } from '@/api/types'
import { Button } from '@/components/ui/Button'
import type { ButtonSize } from '@/components/ui/buttonClass'
import { exportFilename, saveBlob } from '@/lib/download'
import { usePreferences } from '@/lib/preferences'

/** CSV and XLSX downloads for a finished job, preferred format first. */
export function ExportButtons({
  job,
  size = 'md',
  emphasize = true,
}: {
  job: Pick<Job, 'id' | 'query_raw' | 'created_at'>
  size?: ButtonSize
  /** Style the preferred format as the primary action. */
  emphasize?: boolean
}) {
  const [{ defaultFormat }] = usePreferences()
  const download = useMutation({
    mutationFn: async (format: ExportFormat) => {
      const blob = await api.downloadExport(job.id, format)
      saveBlob(blob, exportFilename(job.query_raw, job.created_at, format))
    },
    onError: (error) => toast.error('Download failed', { description: errorMessage(error) }),
  })

  const formats: ExportFormat[] = defaultFormat === 'csv' ? ['csv', 'xlsx'] : ['xlsx', 'csv']

  return (
    <div className="flex gap-2">
      {formats.map((format, index) => (
        <Button
          key={format}
          size={size}
          variant={emphasize && index === 0 ? 'primary' : 'secondary'}
          loading={download.isPending && download.variables === format}
          disabled={download.isPending}
          onClick={() => download.mutate(format)}
          aria-label={`Download ${format.toUpperCase()} for “${job.query_raw}”`}
        >
          {!(download.isPending && download.variables === format) && (
            <Download className="size-4" aria-hidden />
          )}
          {format.toUpperCase()}
        </Button>
      ))}
    </div>
  )
}

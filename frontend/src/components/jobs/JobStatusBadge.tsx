import { CircleAlert, CircleCheck, Clock, LoaderCircle } from 'lucide-react'
import type { JobStatus } from '@/api/types'
import { Badge } from '@/components/ui/Badge'
import { STATUS_LABELS } from '@/lib/jobs'

export function JobStatusBadge({ status }: { status: JobStatus }) {
  if (status === 'succeeded') {
    return (
      <Badge tone="success">
        <CircleCheck className="size-3" aria-hidden />
        {STATUS_LABELS[status]}
      </Badge>
    )
  }
  if (status === 'failed') {
    return (
      <Badge tone="danger">
        <CircleAlert className="size-3" aria-hidden />
        {STATUS_LABELS[status]}
      </Badge>
    )
  }
  return (
    <Badge tone={status === 'queued' ? 'neutral' : 'brand'}>
      {status === 'queued' ? (
        <Clock className="size-3" aria-hidden />
      ) : (
        <LoaderCircle className="size-3 animate-spin" aria-hidden />
      )}
      {STATUS_LABELS[status]}
    </Badge>
  )
}

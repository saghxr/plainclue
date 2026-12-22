import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router'
import type { Job } from '@/api/types'
import { Progress } from '@/components/ui/Progress'
import { formatDateTime, formatRelative, plural } from '@/lib/format'
import { isActive, STATUS_LABELS } from '@/lib/jobs'
import { JobStatusBadge } from './JobStatusBadge'

function outcome(job: Job): string | null {
  if (job.status === 'failed') return 'Not charged'
  if (job.status !== 'succeeded') return null
  const { qualified, with_email: withEmail } = job.stats ?? {}
  if (qualified === undefined) return null
  const leads = plural(qualified, 'lead')
  return withEmail === undefined ? leads : `${leads} · ${withEmail} with email`
}

export function JobList({ jobs, label }: { jobs: Job[]; label: string }) {
  return (
    <ul aria-label={label} className="divide-y divide-line">
      {jobs.map((job) => {
        const detail = outcome(job)
        const hasLeads = job.status === 'succeeded' && (job.stats?.qualified ?? 1) > 0
        return (
          <li
            key={job.id}
            className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:gap-5"
          >
            <div className="min-w-0 flex-1">
              <Link
                to={`/jobs/${job.id}`}
                className="line-clamp-2 rounded font-medium break-words hover:text-brand-700"
              >
                {job.query_raw}
              </Link>
              <p className="mt-0.5 text-[13px] text-muted">
                <time dateTime={job.created_at} title={formatDateTime(job.created_at)}>
                  {formatRelative(job.created_at)}
                </time>
                {detail && ` · ${detail}`}
              </p>
              {isActive(job.status) && (
                <Progress
                  value={job.progress}
                  active
                  label={`${STATUS_LABELS[job.status]}: ${job.query_raw}`}
                  className="mt-2 max-w-sm"
                />
              )}
            </div>
            <div className="flex items-center gap-3 sm:w-64 sm:justify-end">
              <JobStatusBadge status={job.status} />
              <Link
                to={hasLeads ? `/jobs/${job.id}/leads` : `/jobs/${job.id}`}
                className="ml-auto inline-flex items-center gap-1 rounded text-sm font-medium text-brand-700 hover:underline sm:ml-0 sm:w-28 sm:justify-end"
              >
                {hasLeads ? 'View leads' : 'Details'}
                <ArrowRight className="size-4" aria-hidden />
              </Link>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

import { Download, FileSpreadsheet } from 'lucide-react'
import { Link } from 'react-router'
import { useJobs } from '@/api/queries'
import { ExportButtons } from '@/components/jobs/ExportButtons'
import { buttonClass } from '@/components/ui/buttonClass'
import { Card } from '@/components/ui/Card'
import { EmptyState, ErrorState, SkeletonRows } from '@/components/ui/Feedback'
import { PageHeader } from '@/components/ui/PageHeader'
import { formatDateTime, plural } from '@/lib/format'

export default function DownloadsPage() {
  const jobs = useJobs()
  const ready = jobs.data?.filter((job) => job.status === 'succeeded') ?? []

  return (
    <>
      <PageHeader
        title="Downloads"
        description="CSV and XLSX files from your completed searches."
      />

      <Card>
        {jobs.isPending ? (
          <SkeletonRows rows={5} label="Loading downloads" />
        ) : jobs.isError && !jobs.data ? (
          <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />
        ) : ready.length === 0 ? (
          <EmptyState
            icon={Download}
            title="Nothing to download yet"
            description="Files appear here as soon as a search completes."
            action={
              <Link to="/search" className={buttonClass('primary')}>
                Start a search
              </Link>
            }
          />
        ) : (
          <ul aria-label="Available exports" className="divide-y divide-line">
            {ready.map((job) => {
              const count = job.stats?.qualified
              return (
                <li
                  key={job.id}
                  className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:gap-4"
                >
                  <span className="hidden size-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700 sm:grid">
                    <FileSpreadsheet className="size-5" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <Link
                      to={`/jobs/${job.id}/leads`}
                      className="line-clamp-2 rounded font-medium break-words hover:text-brand-700"
                    >
                      {job.query_raw}
                    </Link>
                    <p className="mt-0.5 text-[13px] text-muted">
                      {formatDateTime(job.created_at)}
                      {count !== undefined && ` · ${plural(count, 'lead')}`}
                    </p>
                  </div>
                  {count === 0 ? (
                    <p className="text-sm text-muted">No leads to export</p>
                  ) : (
                    <ExportButtons job={job} size="sm" />
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      <p className="mt-4 text-[13px] text-muted">
        Each file includes position, name, phone, email, rating, reviews, city, state, website,
        website status, verification notes, Google listing link and score.
      </p>
    </>
  )
}

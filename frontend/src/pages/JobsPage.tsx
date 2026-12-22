import { History, Plus } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { useJobs } from '@/api/queries'
import type { Job } from '@/api/types'
import { JobList } from '@/components/jobs/JobList'
import { buttonClass } from '@/components/ui/buttonClass'
import { Card } from '@/components/ui/Card'
import { EmptyState, ErrorState, SkeletonRows } from '@/components/ui/Feedback'
import { PageHeader } from '@/components/ui/PageHeader'
import { cn } from '@/lib/cn'
import { isActive } from '@/lib/jobs'

const TABS = [
  { key: 'all', label: 'All', match: () => true },
  { key: 'running', label: 'Running', match: (job: Job) => isActive(job.status) },
  { key: 'completed', label: 'Completed', match: (job: Job) => job.status === 'succeeded' },
  { key: 'failed', label: 'Failed', match: (job: Job) => job.status === 'failed' },
] as const

export default function JobsPage() {
  const jobs = useJobs()
  const [params, setParams] = useSearchParams()
  const tab = TABS.find((t) => t.key === params.get('status')) ?? TABS[0]
  const visible = jobs.data?.filter(tab.match) ?? []

  return (
    <>
      <PageHeader
        title="Searches"
        description="Every search you’ve run, newest first."
        actions={
          <Link to="/search" className={buttonClass('primary')}>
            <Plus className="size-4" aria-hidden />
            New search
          </Link>
        }
      />

      <div role="group" aria-label="Filter by status" className="mb-4 flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={t.key === tab.key}
            onClick={() => setParams(t.key === 'all' ? {} : { status: t.key }, { replace: true })}
            className={cn(
              'rounded-full border px-3 py-1 text-sm font-medium',
              t.key === tab.key
                ? 'border-brand-600 bg-brand-600 text-white'
                : 'border-line bg-surface text-ink-soft hover:bg-subtle',
            )}
          >
            {t.label}
            {jobs.data && (
              <span className="ml-1.5 tabular-nums opacity-70">
                {jobs.data.filter(t.match).length}
              </span>
            )}
          </button>
        ))}
      </div>

      <Card>
        {jobs.isPending ? (
          <SkeletonRows rows={6} label="Loading searches" />
        ) : jobs.isError && !jobs.data ? (
          <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />
        ) : visible.length > 0 ? (
          <JobList jobs={visible} label={`${tab.label} searches`} />
        ) : (
          <EmptyState
            icon={History}
            title={tab.key === 'all' ? 'No searches yet' : `No ${tab.label.toLowerCase()} searches`}
            description={
              tab.key === 'all' ? 'Your searches and their results will appear here.' : undefined
            }
            action={
              tab.key === 'all' ? (
                <Link to="/search" className={buttonClass('primary')}>
                  Run your first search
                </Link>
              ) : undefined
            }
          />
        )}
      </Card>
    </>
  )
}

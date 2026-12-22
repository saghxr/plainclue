import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowRight,
  CircleCheck,
  PencilLine,
  SearchX,
  Sparkles,
  TriangleAlert,
} from 'lucide-react'
import { useEffect } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { ApiError } from '@/api/errors'
import { queryKeys, useJob } from '@/api/queries'
import type { JobDetail } from '@/api/types'
import { ExportButtons } from '@/components/jobs/ExportButtons'
import { JobStatusBadge } from '@/components/jobs/JobStatusBadge'
import { SearchPlanCard } from '@/components/jobs/SearchPlanCard'
import { StageStepper } from '@/components/jobs/StageStepper'
import { buttonClass } from '@/components/ui/buttonClass'
import { Card, CardHeader } from '@/components/ui/Card'
import { Alert, EmptyState, ErrorState, Skeleton } from '@/components/ui/Feedback'
import { PageHeader } from '@/components/ui/PageHeader'
import { Progress } from '@/components/ui/Progress'
import { formatDateTime, formatDuration, formatNumber, parseApiDate, plural } from '@/lib/format'
import { explainFailure, isActive, isStuckInQueue, isTerminal, STAGES } from '@/lib/jobs'
import { useNow } from '@/lib/useNow'

function BackLink() {
  return (
    <Link
      to="/jobs"
      className="mb-3 inline-flex items-center gap-1.5 rounded text-sm text-muted hover:text-ink"
    >
      <ArrowLeft className="size-4" aria-hidden />
      Searches
    </Link>
  )
}

function RunAgain({ query, label, primary }: { query: string; label: string; primary?: boolean }) {
  return (
    <Link to="/search" state={{ query }} className={buttonClass(primary ? 'primary' : 'secondary')}>
      <PencilLine className="size-4" aria-hidden />
      {label}
    </Link>
  )
}

function ProgressCard({ job }: { job: JobDetail }) {
  const now = useNow(true)
  const stage = STAGES.find((s) => s.key === job.status)
  const elapsed = now - parseApiDate(job.created_at).getTime()

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div role="status">
          <h2 className="font-display text-lg font-semibold">
            {stage?.title ?? 'Waiting to start'}
          </h2>
          <p className="mt-0.5 text-sm text-muted">
            {stage?.detail ?? 'Your search is in the queue'}
          </p>
        </div>
        <p className="font-display text-3xl font-semibold text-brand-700 tabular-nums">
          {job.progress}%
        </p>
      </div>
      <Progress value={job.progress} active label="Search progress" className="mt-4 h-3" />
      <div className="mt-6">
        <StageStepper job={job} />
      </div>

      {job.stats?.scraped !== undefined && (
        <p className="mt-4 text-center text-sm font-medium">
          {plural(job.stats.scraped, 'place')} found so far
        </p>
      )}

      {isStuckInQueue(job, now) && (
        <Alert tone="warning" title="Still waiting to start" className="mt-5">
          Nothing has picked this search up yet. The background worker may be offline.
          {job.cost_credits
            ? ` ${plural(job.cost_credits, 'credit')} stay on hold, and are refunded if the search fails.`
            : ''}
        </Alert>
      )}

      <p className="mt-5 flex flex-wrap justify-between gap-2 border-t border-line pt-4 text-[13px] text-muted">
        <span>You can leave this page. The search keeps running.</span>
        <span className="tabular-nums">Elapsed {formatDuration(elapsed)}</span>
      </p>
    </Card>
  )
}

function Metric({ label, value }: { label: string; value: number | undefined }) {
  return (
    <div className="rounded-xl bg-canvas p-3">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="mt-0.5 font-display text-xl font-semibold">
        {value === undefined ? '–' : formatNumber(value)}
      </dd>
    </div>
  )
}

function SuccessCard({ job }: { job: JobDetail }) {
  const stats = job.stats ?? {}
  const qualified = stats.qualified
  const requested = job.query_plan?.count
  const duration =
    job.started_at && job.finished_at
      ? formatDuration(
          parseApiDate(job.finished_at).getTime() - parseApiDate(job.started_at).getTime(),
        )
      : null

  if (qualified === 0) {
    return (
      <Card>
        <EmptyState
          icon={SearchX}
          title="No businesses matched"
          description={
            <>
              {stats.scraped ? `We checked ${plural(stats.scraped, 'place')}. ` : ''}
              Try a broader location or fewer filters.
              {job.cost_credits
                ? ` This search was still charged ${plural(job.cost_credits, 'credit')}.`
                : ''}
            </>
          }
          action={<RunAgain query={job.query_raw} label="Edit and run again" primary />}
        />
      </Card>
    )
  }

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-4">
        <span className="grid size-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-700">
          <CircleCheck className="size-6" aria-hidden />
        </span>
        <div className="min-w-0 flex-1" role="status">
          <h2 className="font-display text-xl font-semibold">
            {qualified === undefined ? 'Search complete' : plural(qualified, 'qualified lead')}
          </h2>
          <p className="text-sm text-muted">
            {duration ? `Finished in ${duration}` : 'Your results are ready'}
            {stats.scraped ? ` · ${plural(stats.scraped, 'place')} checked` : ''}
          </p>
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Metric label="Passed filters" value={stats.after_filter} />
        <Metric label="With email" value={stats.with_email} />
        <Metric label="With phone" value={stats.with_phone} />
        <Metric label="Website live" value={stats.website_live} />
      </dl>

      {qualified !== undefined && requested !== undefined && qualified < requested && (
        <p className="mt-4 text-sm text-muted">
          You asked for {formatNumber(requested)} and {formatNumber(qualified)} matched. Credits are
          charged for the number requested.
        </p>
      )}

      <div className="mt-5 flex flex-wrap gap-3 border-t border-line pt-5">
        <Link to={`/jobs/${job.id}/leads`} className={buttonClass('primary')}>
          View leads
          <ArrowRight className="size-4" aria-hidden />
        </Link>
        <ExportButtons job={job} emphasize={false} />
      </div>
    </Card>
  )
}

function FailureCard({ job }: { job: JobDetail }) {
  const { title, hint } = explainFailure(job.error)
  return (
    <Card className="border-red-200 p-5 sm:p-6">
      <div className="flex gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-red-50 text-red-700">
          <TriangleAlert className="size-6" aria-hidden />
        </span>
        <div className="min-w-0" role="alert">
          <h2 className="font-display text-lg font-semibold">{title}</h2>
          <p className="mt-1 text-sm text-ink-soft">{hint}</p>
          <p className="mt-2 text-sm font-medium">
            {job.cost_credits
              ? `Your ${plural(job.cost_credits, 'credit')} ${job.cost_credits === 1 ? 'was' : 'were'} refunded.`
              : 'You weren’t charged.'}
          </p>
        </div>
      </div>

      <div className="mt-6">
        <StageStepper job={job} />
      </div>

      {job.error && (
        <details className="mt-5 rounded-xl bg-canvas p-3 text-sm">
          <summary className="font-medium">Technical details</summary>
          <pre className="mt-2 overflow-x-auto font-mono text-xs whitespace-pre-wrap text-ink-soft">
            {job.error}
          </pre>
        </details>
      )}

      <div className="mt-5">
        <RunAgain query={job.query_raw} label="Edit and run again" primary />
      </div>
    </Card>
  )
}

function DetailsCard({ job }: { job: JobDetail }) {
  const credits = !job.cost_credits
    ? 'Not charged'
    : job.status === 'failed'
      ? `${formatNumber(job.cost_credits)} refunded`
      : isActive(job.status)
        ? `${formatNumber(job.cost_credits)} on hold`
        : formatNumber(job.cost_credits)
  const rows: Array<[string, string]> = [
    ['Credits', credits],
    ['Submitted', formatDateTime(job.created_at)],
    ['Finished', job.finished_at ? formatDateTime(job.finished_at) : '–'],
    ['Search ID', job.id],
  ]
  return (
    <Card>
      <CardHeader title="Details" />
      <dl className="divide-y divide-line px-5 pt-2 pb-3 text-sm">
        {rows.map(([term, value]) => (
          <div key={term} className="grid grid-cols-[9rem_1fr] gap-3 py-2.5">
            <dt className="text-muted">{term}</dt>
            <dd className="font-medium break-all">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}

export default function JobPage() {
  const { jobId = '' } = useParams()
  const job = useJob(jobId)
  const queryClient = useQueryClient()
  const location = useLocation()
  const estimate = (location.state as { estimate?: number } | null)?.estimate
  const status = job.data?.status

  // Once finished, the balance (refunds) and the job list are out of date.
  useEffect(() => {
    if (!status || !isTerminal(status)) return
    void queryClient.invalidateQueries({ queryKey: queryKeys.jobs })
    void queryClient.invalidateQueries({ queryKey: queryKeys.me })
  }, [status, queryClient])

  if (!job.data) {
    const missing = job.error instanceof ApiError && job.error.status === 404
    return (
      <>
        <BackLink />
        <Card>
          {job.isPending ? (
            <div role="status" className="space-y-4 p-6">
              <span className="sr-only">Loading search</span>
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : missing ? (
            <EmptyState
              icon={SearchX}
              title="Search not found"
              description="It doesn’t exist, or it belongs to a different account."
              action={
                <Link to="/jobs" className={buttonClass('secondary')}>
                  Back to searches
                </Link>
              }
            />
          ) : (
            <ErrorState error={job.error} onRetry={() => void job.refetch()} />
          )}
        </Card>
      </>
    )
  }

  const data = job.data
  const plannedCount = data.query_plan?.count

  return (
    <>
      <BackLink />
      <PageHeader
        title={data.query_raw}
        documentTitle={isActive(data.status) ? `${data.progress}% · Search` : 'Search'}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <JobStatusBadge status={data.status} />
            Submitted {formatDateTime(data.created_at)}
          </span>
        }
        actions={
          <Link to="/search" className={buttonClass('secondary')}>
            <Sparkles className="size-4" aria-hidden />
            New search
          </Link>
        }
      />

      <div className="space-y-6">
        {job.isError && (
          <Alert tone="warning" title="Connection problem">
            Showing the last update we received. Retrying automatically.
          </Alert>
        )}
        {estimate !== undefined && plannedCount !== undefined && plannedCount !== estimate && (
          <Alert tone="warning" title="Check the lead count">
            The planner read your request as {plural(plannedCount, 'lead')}, not{' '}
            {formatNumber(estimate)}. Credits follow the planner’s number.
          </Alert>
        )}

        {data.status === 'succeeded' ? (
          <SuccessCard job={data} />
        ) : data.status === 'failed' ? (
          <FailureCard job={data} />
        ) : (
          <ProgressCard job={data} />
        )}

        <div className="grid items-start gap-6 lg:grid-cols-2">
          {data.query_plan && <SearchPlanCard plan={data.query_plan} />}
          <DetailsCard job={data} />
        </div>
      </div>
    </>
  )
}

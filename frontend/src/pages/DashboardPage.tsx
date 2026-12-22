import { ArrowRight, Coins, Mail, Plus, Search, Sparkles, Users } from 'lucide-react'
import { useState, type ComponentType, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { useJobs, useMe } from '@/api/queries'
import type { Job } from '@/api/types'
import { JobList } from '@/components/jobs/JobList'
import { Button } from '@/components/ui/Button'
import { buttonClass } from '@/components/ui/buttonClass'
import { Card, CardHeader } from '@/components/ui/Card'
import { EmptyState, ErrorState, Skeleton, SkeletonRows } from '@/components/ui/Feedback'
import { inputClass } from '@/components/ui/inputClass'
import { PageHeader } from '@/components/ui/PageHeader'
import { cn } from '@/lib/cn'
import { EXAMPLE_QUERIES } from '@/lib/examples'
import { formatNumber } from '@/lib/format'
import { isActive } from '@/lib/jobs'

function totals(jobs: Job[]) {
  let leads = 0
  let emails = 0
  let running = 0
  for (const job of jobs) {
    if (isActive(job.status)) running += 1
    if (job.status === 'succeeded') {
      leads += job.stats?.qualified ?? 0
      emails += job.stats?.with_email ?? 0
    }
  }
  return { leads, emails, running }
}

function StatCard({
  label,
  value,
  failed,
  hint,
  icon: Icon,
  tone,
}: {
  label: string
  value: number | undefined
  /** The data couldn't be loaded, so don't show a loading placeholder. */
  failed: boolean
  hint: ReactNode
  icon: ComponentType<{ className?: string }>
  tone: string
}) {
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted">{label}</p>
        <span className={cn('grid size-8 place-items-center rounded-lg', tone)}>
          <Icon className="size-4" />
        </span>
      </div>
      {value === undefined && failed ? (
        <p className="mt-1 font-display text-3xl font-semibold text-muted">–</p>
      ) : value === undefined ? (
        <Skeleton className="mt-2 h-8 w-20" />
      ) : (
        <p className="mt-1 font-display text-3xl font-semibold">{formatNumber(value)}</p>
      )}
      <p className="mt-1 text-[13px] text-muted">{hint}</p>
    </Card>
  )
}

export default function DashboardPage() {
  const me = useMe()
  const jobs = useJobs()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')

  const stats = jobs.data ? totals(jobs.data) : undefined
  const recent = jobs.data?.slice(0, 5)
  const firstName = me.data?.name?.trim().split(/\s+/)[0]

  function startSearch(event: FormEvent) {
    event.preventDefault()
    navigate('/search', { state: { query: query.trim() } })
  }

  return (
    <>
      <PageHeader
        title={firstName ? `Welcome back, ${firstName}` : 'Dashboard'}
        documentTitle="Dashboard"
        description="Find new leads and keep an eye on your searches."
        actions={
          <Link to="/search" className={buttonClass('primary')}>
            <Plus className="size-4" aria-hidden />
            New search
          </Link>
        }
      />

      <Card className="relative overflow-hidden border-brand-200 bg-gradient-to-br from-brand-50 via-surface to-surface p-5 sm:p-6">
        <h2 className="font-display flex items-center gap-2 text-lg font-semibold">
          <Sparkles className="size-5 text-brand-600" aria-hidden />
          Who do you want to reach?
        </h2>
        <form onSubmit={startSearch} className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input
            aria-label="Describe the leads you want"
            className={cn(inputClass, 'h-12 text-base sm:flex-1')}
            placeholder="e.g. 30 bakeries in Lahore with a 4+ rating"
            value={query}
            maxLength={500}
            onChange={(event) => setQuery(event.target.value)}
          />
          <Button type="submit" size="lg">
            Continue
            <ArrowRight className="size-4" aria-hidden />
          </Button>
        </form>
        <p className="mt-2 text-[13px] text-muted">
          You’ll see the estimated credit cost before anything runs.
        </p>
      </Card>

      <section aria-label="Summary" className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard
          label="Credits left"
          value={me.data?.credits}
          failed={me.isError}
          icon={Coins}
          tone="bg-amber-50 text-amber-700"
          hint={
            <Link to="/billing" className="font-medium text-brand-700 hover:underline">
              View usage
            </Link>
          }
        />
        <StatCard
          label="Qualified leads"
          value={stats?.leads}
          failed={jobs.isError}
          icon={Users}
          tone="bg-brand-50 text-brand-700"
          hint="Across completed searches"
        />
        <StatCard
          label="With email"
          value={stats?.emails}
          failed={jobs.isError}
          icon={Mail}
          tone="bg-emerald-50 text-emerald-700"
          hint="Leads you can email"
        />
        <StatCard
          label="Searches"
          value={jobs.data?.length}
          failed={jobs.isError}
          icon={Search}
          tone="bg-sky-50 text-sky-700"
          hint={stats && stats.running > 0 ? `${stats.running} running now` : 'All time'}
        />
      </section>

      <Card className="mt-6">
        <CardHeader
          title="Recent searches"
          action={
            jobs.data && jobs.data.length > 5 ? (
              <Link to="/jobs" className="text-sm font-medium text-brand-700 hover:underline">
                View all
              </Link>
            ) : undefined
          }
        />
        <div className="mt-2">
          {jobs.isPending ? (
            <SkeletonRows rows={3} label="Loading searches" />
          ) : jobs.isError && !jobs.data ? (
            <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />
          ) : recent && recent.length > 0 ? (
            <JobList jobs={recent} label="Recent searches" />
          ) : (
            <EmptyState
              icon={Search}
              title="No searches yet"
              description="Start with one of these, or write your own."
              action={EXAMPLE_QUERIES.slice(0, 3).map((example) => (
                <Link
                  key={example}
                  to="/search"
                  state={{ query: example }}
                  className={buttonClass('secondary', 'sm', 'h-auto py-1.5 whitespace-normal')}
                >
                  {example}
                </Link>
              ))}
            />
          )}
        </div>
      </Card>
    </>
  )
}

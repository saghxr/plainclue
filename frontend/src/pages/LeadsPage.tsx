import { ArrowLeft, Hourglass, Search, SearchX, TriangleAlert, Users, X } from 'lucide-react'
import { useDeferredValue, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError } from '@/api/errors'
import { useJob, useLeads } from '@/api/queries'
import { ExportButtons } from '@/components/jobs/ExportButtons'
import { LeadDetail } from '@/components/leads/LeadDetail'
import { LeadsTable } from '@/components/leads/LeadsTable'
import { Button } from '@/components/ui/Button'
import { buttonClass } from '@/components/ui/buttonClass'
import { Card } from '@/components/ui/Card'
import { EmptyState, ErrorState, SkeletonRows } from '@/components/ui/Feedback'
import { inputClass } from '@/components/ui/inputClass'
import { PageHeader } from '@/components/ui/PageHeader'
import { Progress } from '@/components/ui/Progress'
import { cn } from '@/lib/cn'
import { plural } from '@/lib/format'
import { isActive } from '@/lib/jobs'
import {
  applyLeadFilters,
  matchesSearch,
  NO_FILTERS,
  type LeadFilters,
  type LeadRow,
} from '@/lib/leads'

const toggleClass = (on: boolean) =>
  cn(
    'h-10 rounded-lg border px-3 text-sm font-medium',
    on
      ? 'border-brand-600 bg-brand-50 text-brand-800'
      : 'border-line-strong bg-surface text-ink-soft hover:bg-subtle',
  )

function Results({ leads }: { leads: LeadRow[] }) {
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState<LeadFilters>(NO_FILTERS)
  const [selected, setSelected] = useState<LeadRow | null>(null)
  const deferredSearch = useDeferredValue(search)

  const visible = useMemo(
    () => applyLeadFilters(leads, filters).filter((lead) => matchesSearch(lead, deferredSearch)),
    [leads, filters, deferredSearch],
  )
  const filtered = search !== '' || JSON.stringify(filters) !== JSON.stringify(NO_FILTERS)
  const set = (patch: Partial<LeadFilters>) => setFilters((current) => ({ ...current, ...patch }))

  function clear() {
    setSearch('')
    setFilters(NO_FILTERS)
  }

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 p-4 sm:px-5">
        <div className="relative min-w-52 flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <input
            type="search"
            aria-label="Search leads"
            placeholder="Search name, city, email, phone…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className={cn(inputClass, 'pl-9')}
          />
        </div>
        <select
          aria-label="Website"
          value={filters.website}
          onChange={(event) => set({ website: event.target.value as LeadFilters['website'] })}
          className={cn(inputClass, 'w-auto')}
        >
          <option value="all">Any website</option>
          <option value="live">Live website</option>
          <option value="none">No website</option>
          <option value="social">Social page only</option>
          <option value="problem">Website problem</option>
        </select>
        <select
          aria-label="Minimum rating"
          value={filters.minRating}
          onChange={(event) => set({ minRating: Number(event.target.value) })}
          className={cn(inputClass, 'w-auto')}
        >
          <option value={0}>Any rating</option>
          <option value={3}>3.0+</option>
          <option value={4}>4.0+</option>
          <option value={4.5}>4.5+</option>
        </select>
        <button
          type="button"
          aria-pressed={filters.hasEmail}
          onClick={() => set({ hasEmail: !filters.hasEmail })}
          className={toggleClass(filters.hasEmail)}
        >
          Has email
        </button>
        <button
          type="button"
          aria-pressed={filters.hasPhone}
          onClick={() => set({ hasPhone: !filters.hasPhone })}
          className={toggleClass(filters.hasPhone)}
        >
          Has phone
        </button>
        {filtered && (
          <Button variant="ghost" onClick={clear}>
            <X className="size-4" aria-hidden />
            Clear
          </Button>
        )}
      </div>

      {filtered && (
        <p className="px-4 pb-3 text-[13px] text-muted sm:px-5" role="status">
          {plural(visible.length, 'match', 'matches')} of {plural(leads.length, 'lead')}. Downloads
          always include all of them.
        </p>
      )}

      {visible.length > 0 ? (
        <LeadsTable leads={visible} onOpen={setSelected} />
      ) : (
        <div className="border-t border-line">
          <EmptyState
            icon={SearchX}
            title="No leads match"
            description="Try a different search term or loosen the filters."
            action={
              <Button variant="secondary" onClick={clear}>
                Clear search and filters
              </Button>
            }
          />
        </div>
      )}

      <LeadDetail lead={selected} onClose={() => setSelected(null)} />
    </Card>
  )
}

export default function LeadsPage() {
  const { jobId = '' } = useParams()
  const job = useJob(jobId)
  const succeeded = job.data?.status === 'succeeded'
  const leads = useLeads(jobId, succeeded)

  function body() {
    if (!job.data) {
      if (job.isPending) return <SkeletonRows rows={8} label="Loading leads" />
      if (job.error instanceof ApiError && job.error.status === 404) {
        return (
          <EmptyState
            icon={SearchX}
            title="Search not found"
            description="It doesn’t exist, or it belongs to a different account."
          />
        )
      }
      return <ErrorState error={job.error} onRetry={() => void job.refetch()} />
    }
    if (isActive(job.data.status)) {
      return (
        <EmptyState
          icon={Hourglass}
          title="This search is still running"
          description={
            <>
              Leads appear here as soon as it finishes.
              <Progress
                value={job.data.progress}
                active
                label="Search progress"
                className="mx-auto mt-4 w-64"
              />
            </>
          }
          action={
            <Link to={`/jobs/${jobId}`} className={buttonClass('secondary')}>
              Watch progress
            </Link>
          }
        />
      )
    }
    if (job.data.status === 'failed') {
      return (
        <EmptyState
          icon={TriangleAlert}
          title="This search failed"
          description="There are no leads to show. You were not charged for it."
          action={
            <Link to={`/jobs/${jobId}`} className={buttonClass('primary')}>
              See what happened
            </Link>
          }
        />
      )
    }
    if (leads.isPending) return <SkeletonRows rows={8} label="Loading leads" />
    if (leads.isError) {
      return <ErrorState error={leads.error} onRetry={() => void leads.refetch()} />
    }
    return (
      <EmptyState
        icon={Users}
        title="No leads matched"
        description="Try a broader location or fewer filters."
        action={
          <Link
            to="/search"
            state={{ query: job.data.query_raw }}
            className={buttonClass('primary')}
          >
            Edit and run again
          </Link>
        }
      />
    )
  }

  const rows = succeeded ? leads.data : undefined

  return (
    <>
      <Link
        to={`/jobs/${jobId}`}
        className="mb-3 inline-flex items-center gap-1.5 rounded text-sm text-muted hover:text-ink"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Search summary
      </Link>
      <PageHeader
        title={rows ? plural(rows.length, 'lead') : 'Leads'}
        documentTitle="Leads"
        description={job.data?.query_raw}
        actions={rows && job.data ? <ExportButtons job={job.data} /> : undefined}
      />
      {rows && rows.length > 0 ? <Results leads={rows} /> : <Card>{body()}</Card>}
    </>
  )
}

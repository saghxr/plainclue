import { Coins, CreditCard, Plus, ReceiptText } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useJobDetails, useJobs, useMe } from '@/api/queries'
import type { Job, JobDetail } from '@/api/types'
import { JobStatusBadge } from '@/components/jobs/JobStatusBadge'
import { Button } from '@/components/ui/Button'
import { buttonClass } from '@/components/ui/buttonClass'
import { Card, CardHeader } from '@/components/ui/Card'
import { EmptyState, ErrorState, Skeleton, SkeletonRows } from '@/components/ui/Feedback'
import { PageHeader } from '@/components/ui/PageHeader'
import { formatDate, formatNumber } from '@/lib/format'
import { isActive } from '@/lib/jobs'

const PAGE = 20

type Charge = { used: number; held: number; refunded: number }

function chargeFor(job: JobDetail): Charge {
  const cost = job.cost_credits ?? 0
  if (job.status === 'failed') return { used: 0, held: 0, refunded: cost }
  if (isActive(job.status)) return { used: 0, held: cost, refunded: 0 }
  return { used: cost, held: 0, refunded: 0 }
}

function CreditCell({ detail, pending }: { detail: JobDetail | undefined; pending: boolean }) {
  if (!detail) {
    return pending ? (
      <Skeleton className="ml-auto h-4 w-10" />
    ) : (
      <span className="text-muted">–</span>
    )
  }
  const { used, held, refunded } = chargeFor(detail)
  if (used) return <span className="font-semibold tabular-nums">−{formatNumber(used)}</span>
  if (held) {
    return (
      <span className="font-semibold tabular-nums">
        −{formatNumber(held)} <span className="font-normal text-muted">on hold</span>
      </span>
    )
  }
  return (
    <span className="tabular-nums">
      0{refunded > 0 && <span className="text-muted"> ({formatNumber(refunded)} refunded)</span>}
    </span>
  )
}

function Usage({ jobs }: { jobs: Job[] }) {
  const [shown, setShown] = useState(PAGE)
  const visible = jobs.slice(0, shown)
  // The list endpoint doesn't include cost, so fetch each search's details.
  const details = useJobDetails(visible.map((job) => job.id))

  const totals = details.reduce<Charge>(
    (sum, query) => {
      if (!query.data) return sum
      const charge = chargeFor(query.data)
      return {
        used: sum.used + charge.used,
        held: sum.held + charge.held,
        refunded: sum.refunded + charge.refunded,
      }
    },
    { used: 0, held: 0, refunded: 0 },
  )
  const loading = details.some((query) => query.isPending)

  return (
    <>
      <dl className="grid grid-cols-3 gap-3 px-5 pt-4" aria-busy={loading || undefined}>
        {(
          [
            ['Used', totals.used],
            ['On hold', totals.held],
            ['Refunded', totals.refunded],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="rounded-xl bg-canvas p-3">
            <dt className="text-[13px] text-muted">{label}</dt>
            <dd className="mt-0.5 font-display text-xl font-semibold">
              {loading ? <Skeleton className="h-6 w-12" /> : formatNumber(value)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="px-5 pt-2 text-[13px] text-muted">
        {jobs.length > visible.length
          ? `Totals for the ${formatNumber(visible.length)} most recent searches, listed below.`
          : 'Totals for the searches listed below.'}
      </p>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Credit usage by search</caption>
          <thead className="border-y border-line bg-canvas text-xs text-muted uppercase">
            <tr>
              <th scope="col" className="px-5 py-2 font-semibold">
                Search
              </th>
              <th scope="col" className="hidden px-3 py-2 font-semibold sm:table-cell">
                Date
              </th>
              <th scope="col" className="hidden px-3 py-2 font-semibold md:table-cell">
                Status
              </th>
              <th scope="col" className="px-5 py-2 text-right font-semibold">
                Credits
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {visible.map((job, index) => (
              <tr key={job.id}>
                <td className="w-full max-w-0 px-5 py-3">
                  <Link
                    to={`/jobs/${job.id}`}
                    className="block truncate rounded font-medium hover:text-brand-700"
                  >
                    {job.query_raw}
                  </Link>
                  <span className="text-xs text-muted sm:hidden">{formatDate(job.created_at)}</span>
                </td>
                <td className="hidden px-3 py-3 whitespace-nowrap text-muted sm:table-cell">
                  {formatDate(job.created_at)}
                </td>
                <td className="hidden px-3 py-3 md:table-cell">
                  <JobStatusBadge status={job.status} />
                </td>
                <td className="px-5 py-3 text-right whitespace-nowrap">
                  <CreditCell
                    detail={details[index]?.data}
                    pending={details[index]?.isPending ?? true}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {jobs.length > shown && (
        <div className="border-t border-line p-3 text-center">
          <Button variant="secondary" size="sm" onClick={() => setShown((count) => count + PAGE)}>
            Show older searches
          </Button>
        </div>
      )}
    </>
  )
}

export default function BillingPage() {
  const me = useMe()
  const jobs = useJobs()

  return (
    <>
      <PageHeader title="Credits & billing" description="Your balance and where credits went." />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5">
          <p className="flex items-center gap-2 text-sm text-muted">
            <Coins className="size-4 text-amber-600" aria-hidden />
            Credit balance
          </p>
          {me.data ? (
            <p className="mt-2 font-display text-5xl font-semibold">
              {formatNumber(me.data.credits)}
            </p>
          ) : me.isError ? (
            <p className="mt-2 text-muted">Unavailable</p>
          ) : (
            <Skeleton className="mt-2 h-12 w-24" />
          )}
          <Link to="/search" className={buttonClass('primary', 'sm', 'mt-4')}>
            <Plus className="size-4" aria-hidden />
            New search
          </Link>
        </Card>

        <Card className="p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <ReceiptText className="size-4 text-brand-600" aria-hidden />
            How credits work
          </h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-4 text-sm text-ink-soft">
            <li>1 credit per lead requested, up to 200 per search.</li>
            <li>Charged when the search starts.</li>
            <li>Refunded in full if the search fails.</li>
            <li>Not reduced if fewer businesses match.</li>
          </ul>
        </Card>

        <Card className="p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <CreditCard className="size-4 text-brand-600" aria-hidden />
            Buy credits
          </h2>
          <p className="mt-3 text-sm text-ink-soft">
            Online top-ups and plans aren’t available yet. Ask your PlainClue administrator if you
            need more credits.
          </p>
          <Button variant="secondary" size="sm" className="mt-4" disabled>
            Top up (coming soon)
          </Button>
        </Card>
      </div>

      <Card className="mt-6 overflow-hidden">
        <CardHeader title="Usage" description="Credits for each search." />
        {jobs.isPending ? (
          <SkeletonRows rows={5} label="Loading usage" />
        ) : jobs.isError && !jobs.data ? (
          <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />
        ) : jobs.data && jobs.data.length > 0 ? (
          <Usage jobs={jobs.data} />
        ) : (
          <EmptyState
            icon={ReceiptText}
            title="No usage yet"
            description="Credits you spend on searches will be listed here."
          />
        )}
      </Card>
    </>
  )
}

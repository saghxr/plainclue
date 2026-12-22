import {
  createColumnHelper,
  createPaginatedRowModel,
  createSortedRowModel,
  rowPaginationFeature,
  rowSortingFeature,
  sortFn_basic,
  sortFn_text,
  tableFeatures,
  useTable,
} from '@tanstack/react-table'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react'
import type { MouseEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { inputClass } from '@/components/ui/inputClass'
import { cn } from '@/lib/cn'
import { formatNumber } from '@/lib/format'
import { WEBSITE_STATUS_LABELS, type LeadRow } from '@/lib/leads'
import { displayHost, mailtoHref, safeHttpUrl, telHref } from '@/lib/links'
import { PAGE_SIZES, usePreferences } from '@/lib/preferences'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { ExternalAnchor, Rating, WebsiteBadge } from './parts'

const features = tableFeatures({
  rowSortingFeature,
  rowPaginationFeature,
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  sortFns: { basic: sortFn_basic, text: sortFn_text },
})

const helper = createColumnHelper<typeof features, LeadRow>()

/** Missing values become `undefined` so they always sort last. */
const columns = helper.columns([
  helper.accessor('rank', {
    // Narrow on screen; screen readers still hear "Rank".
    header: () => (
      <>
        <span aria-hidden>#</span>
        <span className="sr-only">Rank</span>
      </>
    ),
    sortFn: 'basic',
    sortDescFirst: false,
  }),
  helper.accessor('name', { header: 'Business', sortFn: 'text' }),
  helper.accessor((row) => row.rating ?? undefined, {
    id: 'rating',
    header: 'Rating',
    sortFn: 'basic',
    sortDescFirst: true,
    sortUndefined: 'last',
  }),
  helper.accessor((row) => row.reviews ?? undefined, {
    id: 'reviews',
    header: 'Reviews',
    sortFn: 'basic',
    sortDescFirst: true,
    sortUndefined: 'last',
  }),
  helper.accessor((row) => row.phone ?? undefined, {
    id: 'phone',
    header: 'Phone',
    sortFn: 'text',
    sortUndefined: 'last',
  }),
  helper.accessor((row) => row.email ?? undefined, {
    id: 'email',
    header: 'Email',
    sortFn: 'text',
    sortUndefined: 'last',
  }),
  helper.accessor(
    (row) => (row.websiteStatus ? WEBSITE_STATUS_LABELS[row.websiteStatus] : undefined),
    { id: 'website', header: 'Website', sortFn: 'text', sortUndefined: 'last' },
  ),
  helper.accessor((row) => row.city ?? undefined, {
    id: 'city',
    header: 'City',
    sortFn: 'text',
    sortUndefined: 'last',
  }),
  helper.accessor((row) => row.score ?? undefined, {
    id: 'score',
    header: 'Score',
    sortFn: 'basic',
    sortDescFirst: true,
    sortUndefined: 'last',
  }),
])

/** Rank and business stay visible while the rest scrolls sideways. */
const STICKY: Record<string, string> = {
  rank: 'sticky left-0 z-[1] w-14 min-w-14 pl-5',
  name: 'sticky left-14 z-[1] shadow-[1px_0_0_var(--color-line)]',
}

const SORT_OPTIONS = [
  { value: 'rank:asc', label: 'Rank' },
  { value: 'rating:desc', label: 'Highest rating' },
  { value: 'reviews:desc', label: 'Most reviews' },
  { value: 'score:desc', label: 'Highest score' },
  { value: 'name:asc', label: 'Name A–Z' },
  { value: 'city:asc', label: 'City A–Z' },
]

function Cell({
  lead,
  column,
  onOpen,
}: {
  lead: LeadRow
  column: string
  onOpen: (lead: LeadRow) => void
}) {
  const empty = <span className="text-muted">–</span>
  switch (column) {
    case 'rank':
      return <span className="text-muted tabular-nums">{lead.rank}</span>
    case 'name':
      return (
        <div className="w-44 2xl:w-64">
          <button
            type="button"
            onClick={() => onOpen(lead)}
            className="line-clamp-2 rounded text-left font-medium hover:text-brand-700 hover:underline"
          >
            {lead.name}
          </button>
          {lead.category && <p className="truncate text-xs text-muted">{lead.category}</p>}
        </div>
      )
    case 'rating':
      return <Rating value={lead.rating} />
    case 'reviews':
      return lead.reviews === null ? (
        empty
      ) : (
        <span className="tabular-nums">{formatNumber(lead.reviews)}</span>
      )
    case 'phone': {
      const href = telHref(lead.phone)
      return href ? (
        <a href={href} className="whitespace-nowrap hover:text-brand-700 hover:underline">
          {lead.phone}
        </a>
      ) : (
        (lead.phone ?? empty)
      )
    }
    case 'email': {
      const href = mailtoHref(lead.email)
      return href ? (
        <a
          href={href}
          title={lead.email ?? undefined}
          className="block max-w-40 truncate hover:text-brand-700 hover:underline 2xl:max-w-64"
        >
          {lead.email}
        </a>
      ) : (
        (lead.email ?? empty)
      )
    }
    case 'website': {
      const url = safeHttpUrl(lead.website)
      return (
        <div className="flex max-w-32 flex-col items-start gap-1 2xl:max-w-48">
          <WebsiteBadge status={lead.websiteStatus} />
          {url && <ExternalAnchor href={url}>{displayHost(url)}</ExternalAnchor>}
        </div>
      )
    }
    case 'city':
      return lead.city ?? empty
    case 'score':
      return lead.score === null ? (
        empty
      ) : (
        <span className="tabular-nums">{lead.score.toFixed(1)}</span>
      )
    default:
      return null
  }
}

function LeadCard({ lead, onOpen }: { lead: LeadRow; onOpen: (lead: LeadRow) => void }) {
  const phone = telHref(lead.phone)
  const email = mailtoHref(lead.email)
  return (
    <li className="px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <button type="button" onClick={() => onOpen(lead)} className="min-w-0 rounded text-left">
          <p className="font-medium break-words">{lead.name}</p>
          <p className="text-xs text-muted">
            {[lead.category, lead.city].filter(Boolean).join(' · ')}
          </p>
        </button>
        <Rating value={lead.rating} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        {phone && (
          <a href={phone} className="text-brand-700">
            {lead.phone}
          </a>
        )}
        {email && (
          <a href={email} className="max-w-full truncate text-brand-700">
            {lead.email}
          </a>
        )}
        <WebsiteBadge status={lead.websiteStatus} />
      </div>
    </li>
  )
}

/** Sortable, paginated lead list: a table on wide screens, cards on phones. */
export function LeadsTable({
  leads,
  onOpen,
}: {
  leads: LeadRow[]
  onOpen: (lead: LeadRow) => void
}) {
  const [{ pageSize }, setPreferences] = usePreferences()
  const wide = useMediaQuery('(min-width: 768px)')
  const table = useTable({
    features,
    columns,
    data: leads,
    getRowId: (row) => String(row.id),
    initialState: {
      sorting: [{ id: 'rank', desc: false }],
      pagination: { pageIndex: 0, pageSize },
    },
  })

  const { pageIndex, pageSize: size } = table.state.pagination
  const total = leads.length
  const from = total === 0 ? 0 : pageIndex * size + 1
  const to = Math.min(total, (pageIndex + 1) * size)
  const sort = table.state.sorting[0]
  const sortValue = sort ? `${sort.id}:${sort.desc ? 'desc' : 'asc'}` : 'rank:asc'
  const rows = table.getRowModel().rows

  function openFromRow(event: MouseEvent, lead: LeadRow) {
    // Links and buttons inside the row keep their own behaviour.
    if ((event.target as HTMLElement).closest('a, button')) return
    if (window.getSelection()?.toString()) return
    onOpen(lead)
  }

  return (
    <>
      {wide ? (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">
              Leads. Activate a column header to sort, or a business name for details.
            </caption>
            <thead className="border-y border-line bg-canvas text-xs text-muted">
              {table.getHeaderGroups().map((group) => (
                <tr key={group.id}>
                  {group.headers.map((header) => {
                    const sorted = header.column.getIsSorted()
                    const Icon =
                      sorted === 'asc' ? ArrowUp : sorted === 'desc' ? ArrowDown : ArrowUpDown
                    return (
                      <th
                        key={header.id}
                        scope="col"
                        aria-sort={
                          sorted === 'asc'
                            ? 'ascending'
                            : sorted === 'desc'
                              ? 'descending'
                              : undefined
                        }
                        className={cn(
                          'px-2 py-2 font-semibold whitespace-nowrap last:pr-5',
                          STICKY[header.column.id] && `${STICKY[header.column.id]} bg-canvas`,
                        )}
                      >
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="inline-flex items-center gap-1 rounded uppercase hover:text-ink"
                        >
                          <table.FlexRender header={header} />
                          <Icon
                            className={cn('size-3.5', sorted ? 'text-brand-700' : 'opacity-40')}
                            aria-hidden
                          />
                        </button>
                      </th>
                    )
                  })}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((row) => (
                // The business name is the keyboard target; row click is a shortcut.
                <tr
                  key={row.id}
                  onClick={(event) => openFromRow(event, row.original)}
                  className="group cursor-pointer align-top hover:bg-brand-50"
                >
                  {row.getAllCells().map((cell) => (
                    <td
                      key={cell.id}
                      className={cn(
                        'px-2 py-3 last:pr-5',
                        STICKY[cell.column.id] &&
                          `${STICKY[cell.column.id]} bg-surface group-hover:bg-brand-50`,
                      )}
                    >
                      <Cell lead={row.original} column={cell.column.id} onOpen={onOpen} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="border-t border-line">
          <label className="flex items-center gap-2 border-b border-line px-4 py-2 text-sm text-muted">
            Sort by
            <select
              value={sortValue}
              onChange={(event) => {
                const [id = 'rank', direction] = event.target.value.split(':')
                table.setSorting([{ id, desc: direction === 'desc' }])
              }}
              className={cn(inputClass, 'h-8 w-auto flex-1')}
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <ul aria-label="Leads" className="divide-y divide-line">
            {rows.map((row) => (
              <LeadCard key={row.id} lead={row.original} onOpen={onOpen} />
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm sm:px-5">
        <label className="flex items-center gap-2 text-muted">
          Rows per page
          <select
            value={size}
            onChange={(event) => {
              const next = Number(event.target.value)
              table.setPageSize(next)
              setPreferences({ pageSize: next })
            }}
            className={cn(inputClass, 'h-8 w-20')}
          >
            {PAGE_SIZES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center gap-2">
          <span className="text-muted tabular-nums" role="status">
            {from}–{to} of {total}
          </span>
          <Button
            variant="secondary"
            size="icon"
            aria-label="Previous page"
            disabled={!table.getCanPreviousPage()}
            onClick={() => table.previousPage()}
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <Button
            variant="secondary"
            size="icon"
            aria-label="Next page"
            disabled={!table.getCanNextPage()}
            onClick={() => table.nextPage()}
          >
            <ChevronRight className="size-4" aria-hidden />
          </Button>
        </div>
      </div>
    </>
  )
}

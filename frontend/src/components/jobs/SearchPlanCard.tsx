import type { QueryPlan } from '@/api/types'
import { Card, CardHeader } from '@/components/ui/Card'
import { formatNumber } from '@/lib/format'

const SORT_LABELS = {
  rating_desc: 'Highest rated first',
  reviews_desc: 'Most reviewed first',
  relevance: 'Most relevant first',
}

function filterList(plan: QueryPlan): string[] {
  const filters = plan.filters ?? {}
  return [
    filters.min_rating != null ? `Rating ${filters.min_rating}+` : null,
    filters.min_reviews ? `${formatNumber(filters.min_reviews)}+ reviews` : null,
    filters.no_website === true ? 'Without a website' : null,
    filters.no_website === false ? 'With a website' : null,
    filters.categories_include?.length ? `Only: ${filters.categories_include.join(', ')}` : null,
    filters.categories_exclude?.length
      ? `Excluding: ${filters.categories_exclude.join(', ')}`
      : null,
  ].filter((item): item is string => item !== null)
}

/** How the server understood the request, so misreadings are easy to spot. */
export function SearchPlanCard({ plan }: { plan: QueryPlan }) {
  const filters = filterList(plan)
  const rows: Array<[string, string]> = [
    ['Business type', plan.search_terms?.join(', ') || 'Not specified'],
    ['Location', plan.location || 'Not specified'],
    ['Leads requested', plan.count ? formatNumber(plan.count) : 'Default'],
    ['Filters', filters.length ? filters.join(' · ') : 'None'],
    ['Order', SORT_LABELS[plan.sort ?? 'rating_desc']],
  ]
  return (
    <Card>
      <CardHeader title="How we read your request" />
      <dl className="divide-y divide-line px-5 pt-2 pb-3 text-sm">
        {rows.map(([term, value]) => (
          <div key={term} className="grid grid-cols-[9rem_1fr] gap-3 py-2.5">
            <dt className="text-muted">{term}</dt>
            <dd className="font-medium break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}

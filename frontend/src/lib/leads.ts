import type { ApiLead, LeadVerification, WebsiteStatus } from '@/api/types'
import { safeHttpUrl } from './links'

/** Flattened, typed view of a lead for the table and detail panel. */
export type LeadRow = {
  id: number
  rank: number
  name: string
  category: string | null
  address: string | null
  city: string | null
  state: string | null
  phone: string | null
  phoneSource: 'google' | 'page' | null
  email: string | null
  extraEmails: string[]
  website: string | null
  websiteStatus: WebsiteStatus | null
  websiteTitle: string | null
  mapsUrl: string | null
  rating: number | null
  reviews: number | null
  score: number | null
  signals: { clickToCall: boolean; serviceArea: boolean; quotePath: boolean }
  notes: string[]
}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null

/** Pydantic serialises Decimal (rating, score) as a string. */
function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export function toLeadRow(lead: ApiLead, index: number): LeadRow {
  const data = lead.data ?? {}
  const verification = (lead.verification ?? {}) as LeadVerification
  return {
    id: lead.id,
    rank: lead.position ?? index + 1,
    name: text(lead.name) ?? 'Unnamed business',
    category: text(data.categoryName) ?? text(data.category),
    // Newer backends return these as fields; older ones only inside `data`.
    address: text(lead.address) ?? text(data.address),
    city: text(lead.city),
    state: text(lead.state),
    phone: text(lead.phone),
    phoneSource: verification.phone_source ?? null,
    email: text(lead.email),
    extraEmails: Array.isArray(verification.emails_extra)
      ? verification.emails_extra.filter((e): e is string => Boolean(text(e)))
      : [],
    website: text(lead.website),
    websiteStatus: verification.website_status ?? null,
    websiteTitle: text(verification.website_title),
    mapsUrl: safeHttpUrl(lead.google_listing_url ?? data.url),
    rating: toNumber(lead.rating),
    reviews: toNumber(lead.reviews),
    score: toNumber(lead.score),
    signals: {
      clickToCall: verification.has_click_to_call === true,
      serviceArea: verification.service_area === true,
      quotePath: verification.quote_path === true,
    },
    notes: Array.isArray(verification.notes) ? verification.notes.map(String) : [],
  }
}

export type WebsiteGroup = 'live' | 'none' | 'social' | 'problem' | 'unknown'

export function websiteGroup(status: WebsiteStatus | null): WebsiteGroup {
  switch (status) {
    case 'LIVE':
    case 'LIVE_FIXED':
      return 'live'
    case 'NONE':
      return 'none'
    case 'SOCIAL':
      return 'social'
    case 'DEAD':
    case 'BLOCKED':
    case 'UNREACHABLE':
    case 'TIMEOUT':
    case 'ERROR':
      return 'problem'
    default:
      return 'unknown'
  }
}

export const WEBSITE_STATUS_LABELS: Record<WebsiteStatus, string> = {
  NONE: 'No website',
  LIVE: 'Live',
  LIVE_FIXED: 'Live (URL fixed)',
  DEAD: 'Dead link',
  BLOCKED: 'Blocked',
  UNREACHABLE: 'Unreachable',
  TIMEOUT: 'Timed out',
  SOCIAL: 'Social only',
  ERROR: 'Check failed',
}

export type LeadFilters = {
  website: 'all' | 'live' | 'none' | 'social' | 'problem'
  hasEmail: boolean
  hasPhone: boolean
  minRating: number
}

export const NO_FILTERS: LeadFilters = {
  website: 'all',
  hasEmail: false,
  hasPhone: false,
  minRating: 0,
}

export function applyLeadFilters(rows: LeadRow[], filters: LeadFilters): LeadRow[] {
  return rows.filter(
    (row) =>
      (filters.website === 'all' || websiteGroup(row.websiteStatus) === filters.website) &&
      (!filters.hasEmail || row.email !== null) &&
      (!filters.hasPhone || row.phone !== null) &&
      (filters.minRating === 0 || (row.rating ?? 0) >= filters.minRating),
  )
}

/** Text searched by the results search box. */
export function searchText(row: LeadRow): string {
  return [
    row.name,
    row.category,
    row.address,
    row.city,
    row.state,
    row.phone,
    row.email,
    ...row.extraEmails,
    row.website,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

/** Every whitespace-separated term must appear somewhere in the lead. */
export function matchesSearch(row: LeadRow, query: string): boolean {
  const haystack = searchText(row)
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => haystack.includes(term))
}

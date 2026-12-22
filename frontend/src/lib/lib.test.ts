import { describe, expect, it } from 'vitest'
import { safeNextPath } from '@/auth/nextPath'
import { isExpired } from '@/auth/tokenStore'
import { leads } from '@/test/fixtures'
import { exportFilename } from './download'
import { parseApiDate } from './format'
import { explainFailure, stageState } from './jobs'
import { applyLeadFilters, matchesSearch, NO_FILTERS, toLeadRow } from './leads'
import { mailtoHref, safeHttpUrl, telHref } from './links'

describe('parseApiDate', () => {
  it('treats timestamps without a zone as UTC (SQLite drops it)', () => {
    expect(parseApiDate('2026-12-22T00:01:35.619436').toISOString()).toBe(
      '2026-12-22T00:01:35.619Z',
    )
    expect(parseApiDate('2026-12-22T05:00:00+05:00').toISOString()).toBe('2026-12-22T00:00:00.000Z')
  })
})

describe('lead rows', () => {
  const rows = leads.map(toLeadRow)

  it('falls back to the raw record when the address fields are absent', () => {
    const [first] = leads
    if (!first) throw new Error('fixture missing')
    const older = toLeadRow(
      {
        ...first,
        address: undefined,
        google_listing_url: undefined,
        data: { address: 'Old Road', url: 'https://maps.example/old' },
      },
      0,
    )
    expect(older).toMatchObject({ address: 'Old Road', mapsUrl: 'https://maps.example/old' })
  })

  it('converts decimal strings to numbers', () => {
    expect(rows[0]).toMatchObject({ rating: 4.2, score: 24.1, category: 'Bakery', rank: 1 })
  })

  it('filters and searches', () => {
    expect(applyLeadFilters(rows, { ...NO_FILTERS, hasEmail: true })).toHaveLength(1)
    expect(applyLeadFilters(rows, { ...NO_FILTERS, minRating: 4.5 })).toHaveLength(1)
    expect(applyLeadFilters(rows, { ...NO_FILTERS, website: 'live' })[0]?.id).toBe(1)
    expect(rows.filter((row) => matchesSearch(row, 'lahore BAKERY'))).toHaveLength(1)
  })
})

describe('untrusted values', () => {
  it('only links safe URLs, emails and phone numbers', () => {
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull()
    expect(safeHttpUrl('data:text/html,hi')).toBeNull()
    expect(safeHttpUrl('https://ok.example/a')).toBe('https://ok.example/a')
    expect(mailtoHref('a@b.co?bcc=evil@x.com')).toBeNull()
    expect(mailtoHref('a@b.co')).toBe('mailto:a@b.co')
    expect(telHref('+92 (300) 123-4567')).toBe('tel:+923001234567')
    expect(telHref('call us')).toBeNull()
  })

  it('refuses off-site return paths', () => {
    expect(safeNextPath('//evil.example')).toBe('/')
    expect(safeNextPath('/\\evil.example')).toBe('/')
    expect(safeNextPath('https://evil.example')).toBe('/')
    expect(safeNextPath('/jobs/1')).toBe('/jobs/1')
  })

  it('builds a tidy file name from any query', () => {
    expect(exportFilename('Find 30 bakeries in Lahore!', '2026-12-22T00:01:35', 'csv')).toBe(
      'plainclue-find-30-bakeries-in-lahore-2026-12-22.csv',
    )
    expect(exportFilename('///', '2026-12-22T00:01:35', 'xlsx')).toBe(
      'plainclue-leads-2026-12-22.xlsx',
    )
  })
})

describe('jobs', () => {
  it('marks the stage where a job failed', () => {
    const failed = { status: 'failed', stage: 'verifying' } as const
    expect(stageState(failed, 'processing')).toBe('done')
    expect(stageState(failed, 'verifying')).toBe('failed')
    expect(stageState(failed, 'scoring')).toBe('pending')
    expect(stageState({ status: 'failed', stage: null }, 'planning')).toBe('failed')
    expect(stageState({ status: 'queued', stage: null }, 'planning')).toBe('pending')
  })

  it('explains known worker errors', () => {
    expect(explainFailure('Apify rate limit hit — retry later').title).toMatch(/busy/)
    expect(explainFailure('something odd').title).toMatch(/Something went wrong/)
  })

  it('reads expiry from a token without verifying it', () => {
    const token = (exp: number) => `h.${btoa(JSON.stringify({ exp }))}.s`
    expect(isExpired(token(Date.now() / 1000 - 1))).toBe(true)
    expect(isExpired(token(Date.now() / 1000 + 60))).toBe(false)
    expect(isExpired('not-a-jwt')).toBe(false) // the server decides
  })
})

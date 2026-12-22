import { describe, expect, it } from 'vitest'
import {
  composeQuery,
  detectLeadCount,
  estimateCredits,
  mentionsLocation,
  plannerFirstNumber,
} from './leadQuery'

const count = (text: string) => detectLeadCount(text)?.value ?? null

describe('detectLeadCount', () => {
  it.each([
    ['Find 30 bakeries in Lahore', 30],
    ['20 electricians in Dallas TX with 4.3+ rating and 25+ reviews', 20],
    ['Dentists near DHA Phase 6, 15 leads please', 15],
    ['plumbers in Austin, top 25', 25],
    ['at least 40 gyms in Karachi', 40],
    ['fifty cafes in Islamabad', 50],
    ['Find 1,000 dentists in Multan', 1000],
  ])('reads the lead count from %j', (query, expected) => {
    expect(count(query)).toBe(expected)
  })

  it.each([
    'electricians in Dallas with 4.5+ rating',
    'salons rated 4 and above',
    'bakeries in DHA Phase 5 Lahore',
    'cafes in F-10 Islamabad',
    'gyms in G-9/4',
    'salons near 5th avenue',
    'restaurants within 5 km of Gulberg',
    'shops with 100+ reviews in Lahore',
    'bakeries in 54000 Lahore',
  ])('finds no lead count in %j', (query) => {
    expect(count(query)).toBeNull()
  })
})

describe('composeQuery', () => {
  it('keeps a query whose first number is already the count', () => {
    expect(composeQuery('Find 30 bakeries in Lahore', 30)).toBe('Find 30 bakeries in Lahore')
  })

  it.each([
    ['bakeries in Lahore', 30, '30 bakeries in Lahore'],
    ['Find bakeries in Lahore', 30, 'Find 30 bakeries in Lahore'],
    ['Find the best bakeries in Lahore', 10, 'Find 10 best bakeries in Lahore'],
    ['Give me a list of cafes in Karachi', 25, 'Give me 25 cafes in Karachi'],
    ['List of cafes in Karachi', 25, '25 cafes in Karachi'],
    ['I’m looking for plumbers in Austin', 12, 'I’m looking for 12 plumbers in Austin'],
    ["I'm looking for plumbers in Austin", 12, "I'm looking for 12 plumbers in Austin"],
    ['electricians with 4.5+ rating', 30, '30 electricians with 4.5+ rating'],
    ['bakeries in DHA Phase 5 Lahore', 30, '30 bakeries in DHA Phase 5 Lahore'],
  ])('puts the count first: %j with %i', (query, wanted, expected) => {
    expect(composeQuery(query, wanted)).toBe(expected)
  })

  it('rewrites the stated count when the user picks a different one', () => {
    expect(composeQuery('Find 30 bakeries in Lahore', 50)).toBe('Find 50 bakeries in Lahore')
    expect(composeQuery('fifty cafes in Islamabad', 20)).toBe('20 cafes in Islamabad')
  })

  it('caps at the backend maximum of 200', () => {
    expect(composeQuery('Find 500 lawyers in Karachi', 500)).toBe('Find 200 lawyers in Karachi')
    expect(estimateCredits(500)).toBe(200)
    expect(estimateCredits(0)).toBe(1)
  })

  it('trims punctuation that would stop the location being read', () => {
    expect(composeQuery('30 bakeries in Lahore!', 30)).toBe('30 bakeries in Lahore')
  })

  it('always makes the intended count the planner’s first number', () => {
    const queries = [
      'electricians in Dallas with 4.5+ rating and 25+ reviews',
      'top salons rated 4 in Phase 2',
      '4+ star salons, 20 leads in Karachi',
      'Sector 7 bakeries in Lahore',
    ]
    for (const query of queries) {
      expect(plannerFirstNumber(composeQuery(query, 17))).toBe(17)
    }
  })
})

describe('mentionsLocation', () => {
  it('spots a location phrase', () => {
    expect(mentionsLocation('bakeries in Lahore')).toBe(true)
    expect(mentionsLocation('at least 30 bakeries')).toBe(false)
    expect(mentionsLocation('bakeries in')).toBe(false)
  })
})

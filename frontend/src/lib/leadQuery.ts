/**
 * The API has no estimate endpoint. `POST /jobs` plans the query on the server
 * and holds `min(count, 200)` credits, so the client estimate has to agree with
 * how the server will read the query.
 *
 * The rule-based planner takes the FIRST number in the text as the lead count
 * ("…4.5+ rating" → 4 leads, "DHA Phase 5" → 5 leads). `composeQuery` therefore
 * makes sure the intended count is the first number that gets sent, which the
 * LLM planner also reads correctly.
 */
export const MAX_LEADS = 200
export const MIN_QUERY_LENGTH = 5
export const MAX_QUERY_LENGTH = 500

export type CountMatch = { value: number; start: number; end: number }

const WORD_NUMBERS: Record<string, number> = {
  ten: 10,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  'a hundred': 100,
  'one hundred': 100,
  'two hundred': 200,
}

// Text after a number that shows it is a threshold or unit, not a lead count.
const NOT_A_COUNT_AFTER =
  /^\s*\+?\s*-?\s*(?:stars?\b|ratings?\b|reviews?\b|kms?\b|kilomet|miles?\b|mi\b|met(?:er|re)s?\b|years?\b|yrs?\b|%|employees?\b|usd\b|am\b|pm\b|marla\b|kanal\b)/i
// Text before a number that shows it is part of an address or a rating.
const NOT_A_COUNT_BEFORE =
  /(?:\bphase|\bsector|\bblock|\bstreet|\bst\.?|\broad|\brd\.?|\bfloor|\broute|\bhighway|\bunit|\bsuite|\bavenue|\bave\.?|\bgali|\bsince|\brated|\bratings?(?:\s+of)?|#|[$€£]|\brs\.?)\s*$/i
const COUNT_NOUN =
  /^\s*(?:leads?|results?|businesses|companies|contacts|prospects|places|listings)\b/i
const COUNT_CUE = /\b(?:top|first|limit(?:\s+to)?|max(?:imum)?(?:\s+of)?|up\s+to|only)\s*$/i
// "at least 30" and "around 30" are about quantity, not place.
const LOCATION_PREPOSITION = /\b(?:in|near|around(?!\s+\d)|at(?!\s+(?:least|most)\b))\b/i

function numberCandidates(text: string): CountMatch[] {
  const candidates: CountMatch[] = []
  for (const match of text.matchAll(/\d+(?:[.,]\d+)*/g)) {
    const raw = match[0]
    const start = match.index
    const end = start + raw.length
    const before = text.slice(0, start)
    const after = text.slice(end)

    const grouped = /^\d{1,3}(?:,\d{3})+$/.test(raw)
    if (/[.,]/.test(raw) && !grouped) continue // decimals such as 4.5
    if (/[A-Za-z0-9]$|[A-Za-z]-$|\/$/.test(before)) continue // F-10, G9, 9/4
    if (/^[A-Za-z]|^\/\d/.test(after)) continue // 5th, 3d, 9/4
    if (NOT_A_COUNT_AFTER.test(after) || NOT_A_COUNT_BEFORE.test(before)) continue

    const digits = raw.replace(/,/g, '')
    if (digits.length >= 5 && !COUNT_NOUN.test(after)) continue // postal codes
    const value = Number(digits)
    if (value > 0) candidates.push({ value, start, end })
  }

  for (const match of text.matchAll(
    /\b(?:a hundred|one hundred|two hundred|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b/gi,
  )) {
    const value = WORD_NUMBERS[match[0].toLowerCase()]
    const end = match.index + match[0].length
    if (value && !NOT_A_COUNT_AFTER.test(text.slice(end))) {
      candidates.push({ value, start: match.index, end })
    }
  }
  return candidates.sort((a, b) => a.start - b.start)
}

/** The number in the text that states how many leads are wanted, if any. */
export function detectLeadCount(text: string): CountMatch | null {
  const candidates = numberCandidates(text)
  const location = LOCATION_PREPOSITION.exec(text)
  const headEnd = location ? location.index : text.length

  return (
    candidates.find((c) => COUNT_NOUN.test(text.slice(c.end))) ??
    candidates.find((c) => COUNT_CUE.test(text.slice(0, c.start))) ??
    candidates.find((c) => c.start < headEnd) ??
    null
  )
}

export function replaceCount(text: string, match: CountMatch, count: number): string {
  return text.slice(0, match.start) + String(count) + text.slice(match.end)
}

/** Mirrors the backend's rule-based planner: the first 1–3 digit number. */
export function plannerFirstNumber(text: string): number | null {
  const match = /\b(\d{1,3})\b/.exec(text)
  return match ? Number(match[1]) : null
}

const COMMAND_PREFIX =
  /^(?:(?:please|pls|kindly)\s+)?(?:(?:can|could)\s+you\s+)?(?:(?:i\s+need|i\s+want|i(?:\s+a|['’])m\s+looking\s+for|looking\s+for|search\s+for|find|get|show|list(?!\s+of\b)|give|fetch|pull|generate|need|want)(?:\s+(?:me|us))?\s+)/i
const LEADING_FILLER = /^(?:(?:(?:a|the)\s+)?list\s+of|the|some|all|any|a\s+few)\s+/i

function insertCount(text: string, count: number): string {
  const prefix = COMMAND_PREFIX.exec(text)?.[0] ?? ''
  const rest = text.slice(prefix.length).replace(LEADING_FILLER, '')
  return `${prefix}${count} ${rest}`
}

export function clampCount(count: number): number {
  if (!Number.isFinite(count)) return 1
  return Math.min(MAX_LEADS, Math.max(1, Math.round(count)))
}

/** 1 credit per requested lead, capped at 200 (app/api/jobs.py). */
export function estimateCredits(count: number): number {
  return clampCount(count)
}

/** The query actually sent: the user's words, with `count` as the first number. */
export function composeQuery(text: string, count: number): string {
  let query = text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[?!;:]+$/, '')
  const wanted = clampCount(count)

  const detected = detectLeadCount(query)
  if (detected) {
    const written = query.slice(detected.start, detected.end)
    if (written !== String(wanted)) query = replaceCount(query, detected, wanted)
  }
  return plannerFirstNumber(query) === wanted ? query : insertCount(query, wanted)
}

export function mentionsLocation(text: string): boolean {
  const match = LOCATION_PREPOSITION.exec(text)
  return match !== null && /^\s+\S/.test(text.slice(match.index + match[0].length))
}

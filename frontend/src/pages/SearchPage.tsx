import { Coins, Sparkles } from 'lucide-react'
import { useState, type FormEvent, type KeyboardEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { ApiError, errorMessage } from '@/api/errors'
import { useCreateJob, useMe } from '@/api/queries'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Alert, Skeleton } from '@/components/ui/Feedback'
import { inputClass } from '@/components/ui/inputClass'
import { PageHeader } from '@/components/ui/PageHeader'
import { cn } from '@/lib/cn'
import { EXAMPLE_QUERIES } from '@/lib/examples'
import { formatNumber, plural } from '@/lib/format'
import {
  clampCount,
  composeQuery,
  detectLeadCount,
  estimateCredits,
  MAX_LEADS,
  MAX_QUERY_LENGTH,
  mentionsLocation,
  MIN_QUERY_LENGTH,
  replaceCount,
} from '@/lib/leadQuery'
import { usePreferences } from '@/lib/preferences'

const PRESETS = [10, 30, 50, 100, 200]

export default function SearchPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const me = useMe()
  const [{ defaultLeadCount }] = usePreferences()
  const create = useCreateJob()

  const prefill = (location.state as { query?: string } | null)?.query ?? ''
  const [text, setText] = useState(prefill)
  const [chosenCount, setChosenCount] = useState<number | null>(null)
  const [countDraft, setCountDraft] = useState<string | null>(null)

  // A number written in the request wins; otherwise the control below decides.
  const detected = detectLeadCount(text)
  const count = clampCount(detected?.value ?? chosenCount ?? defaultLeadCount)
  const trimmed = text.trim()
  const sent = trimmed ? composeQuery(text, count) : ''

  const cost = estimateCredits(count)
  const balance = me.data?.credits
  const insufficient = balance !== undefined && cost > balance
  const tooShort = trimmed.length < MIN_QUERY_LENGTH
  const tooLong = sent.length > MAX_QUERY_LENGTH
  const canSubmit = !tooShort && !tooLong && !insufficient && !create.isPending

  const error = create.error instanceof ApiError ? create.error : null
  // The server may have started (and charged) the search before the reply was
  // lost. `queue_unavailable` is the exception: the server refunds and says so.
  const mayHaveStarted =
    error !== null &&
    error.code !== 'queue_unavailable' &&
    (error.status === 0 || error.status >= 500)

  function updateText(value: string) {
    setText(value)
    if (create.isError) create.reset()
  }

  function updateCount(value: number) {
    const next = clampCount(value)
    setChosenCount(next)
    if (detected) updateText(replaceCount(text, detected, next))
  }

  function submit(event?: FormEvent) {
    event?.preventDefault()
    if (!canSubmit) return
    create.mutate(sent, {
      onSuccess: (job) => navigate(`/jobs/${job.id}`, { state: { estimate: cost } }),
    })
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit()
  }

  return (
    <>
      <PageHeader
        title="AI lead search"
        description="Describe the businesses you’re looking for in your own words."
      />

      <form onSubmit={submit} className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Card className="p-5 sm:p-6">
          <label htmlFor="query" className="flex items-center gap-2 text-sm font-semibold">
            <Sparkles className="size-4 text-brand-600" aria-hidden />
            What leads do you need?
          </label>
          <textarea
            id="query"
            rows={4}
            value={text}
            maxLength={MAX_QUERY_LENGTH}
            onChange={(event) => updateText(event.target.value)}
            onKeyDown={onKeyDown}
            aria-describedby="query-help"
            aria-invalid={error?.fieldErrors.query || tooLong ? true : undefined}
            placeholder="e.g. Find 30 bakeries in Lahore with a 4+ rating and at least 25 reviews"
            className={cn(inputClass, 'mt-3 h-auto resize-y py-3 text-base')}
          />
          <div id="query-help" className="mt-1.5 flex justify-between gap-3 text-[13px] text-muted">
            <span>
              {error?.fieldErrors.query ? (
                <span className="text-red-700">{error.fieldErrors.query}</span>
              ) : tooLong ? (
                <span className="text-red-700">
                  Too long once the lead count is added. Please shorten it.
                </span>
              ) : trimmed.length >= 8 && !mentionsLocation(trimmed) ? (
                <span className="text-amber-700">
                  Tip: add a place, such as “in Lahore”, so results are relevant.
                </span>
              ) : (
                'Include a business type and a place. Ratings and review counts work as filters.'
              )}
            </span>
            <span className="shrink-0 tabular-nums">
              {text.length}/{MAX_QUERY_LENGTH}
            </span>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {EXAMPLE_QUERIES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => updateText(example)}
                className="rounded-full border border-line bg-canvas px-3 py-1 text-left text-[13px] text-ink-soft hover:border-brand-300 hover:bg-brand-50"
              >
                {example}
              </button>
            ))}
          </div>

          <fieldset className="mt-6 border-t border-line pt-5">
            <legend className="sr-only">Number of leads</legend>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label htmlFor="lead-count" className="text-sm font-semibold">
                Number of leads
              </label>
              <div role="group" aria-label="Common amounts" className="flex flex-wrap gap-1.5">
                {PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={count === preset}
                    onClick={() => updateCount(preset)}
                    className={cn(
                      'min-w-11 rounded-lg border px-2.5 py-1 text-sm font-medium tabular-nums',
                      count === preset
                        ? 'border-brand-600 bg-brand-50 text-brand-800'
                        : 'border-line text-ink-soft hover:bg-subtle',
                    )}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-3 flex items-center gap-4">
              <input
                type="range"
                aria-label="Number of leads slider"
                min={1}
                max={MAX_LEADS}
                value={count}
                onChange={(event) => updateCount(Number(event.target.value))}
                className="min-w-0 flex-1 accent-brand-600"
              />
              <input
                id="lead-count"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_LEADS}
                value={countDraft ?? count}
                onChange={(event) => {
                  setCountDraft(event.target.value)
                  const value = Number(event.target.value)
                  if (Number.isInteger(value) && value >= 1 && value <= MAX_LEADS) {
                    updateCount(value)
                  }
                }}
                onBlur={() => setCountDraft(null)}
                className={cn(inputClass, 'w-24 tabular-nums')}
              />
            </div>
            {detected && detected.value > MAX_LEADS && (
              <p className="mt-2 text-[13px] text-amber-700">
                A single search returns up to {MAX_LEADS} leads, so we’ll ask for {MAX_LEADS}.
              </p>
            )}
          </fieldset>

          {error && !error.fieldErrors.query && (
            <Alert
              tone="danger"
              title="The search didn’t start"
              className="mt-5"
              action={
                mayHaveStarted ? (
                  <Link to="/jobs" className="font-semibold underline">
                    Check your searches
                  </Link>
                ) : undefined
              }
            >
              {errorMessage(error)}
              {mayHaveStarted &&
                ' It may still have been created, so check before retrying to avoid paying twice.'}
            </Alert>
          )}

          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button type="submit" size="lg" loading={create.isPending} disabled={!canSubmit}>
              {create.isPending ? 'Planning your search…' : 'Start search'}
            </Button>
            <p role="status" className="text-[13px] text-muted">
              {create.isPending ? (
                'Reading your request. This can take a moment; please keep this page open.'
              ) : (
                <>
                  Uses about {plural(cost, 'credit')}.
                  <span className="hidden sm:inline"> Press Ctrl or ⌘ + Enter to start.</span>
                </>
              )}
            </p>
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Coins className="size-4 text-amber-600" aria-hidden />
              Estimated cost
            </h2>
            <p className="mt-2" aria-live="polite">
              <span className="font-display text-4xl font-semibold">{formatNumber(cost)}</span>{' '}
              <span className="text-muted">{cost === 1 ? 'credit' : 'credits'}</span>
            </p>
            <dl className="mt-4 space-y-1.5 border-t border-line pt-3 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Your balance</dt>
                <dd className="font-medium tabular-nums">
                  {balance !== undefined ? (
                    formatNumber(balance)
                  ) : me.isError ? (
                    'Unavailable'
                  ) : (
                    <Skeleton className="h-4 w-12" />
                  )}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">After this search</dt>
                <dd className={cn('font-medium tabular-nums', insufficient && 'text-red-700')}>
                  {balance === undefined ? '–' : formatNumber(balance - cost)}
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-[13px] text-muted">
              1 credit per lead requested. Charged when you start and refunded if the search fails.
              It isn’t reduced if fewer businesses match.
            </p>
            {insufficient && (
              <Alert
                tone="warning"
                title="Not enough credits"
                className="mt-3"
                action={
                  balance > 0 ? (
                    <Button size="sm" variant="secondary" onClick={() => updateCount(balance)}>
                      Use {plural(balance, 'lead')}
                    </Button>
                  ) : (
                    <Link to="/billing" className="font-semibold underline">
                      See credit options
                    </Link>
                  )
                }
              >
                {balance > 0 ? 'Ask for fewer leads to continue.' : 'You have no credits left.'}
              </Alert>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="text-sm font-semibold">What we’ll send</h2>
            <p
              data-testid="sent-query"
              className={cn('mt-2 text-sm break-words', !sent && 'text-muted')}
            >
              {sent || 'Your request appears here as you type.'}
            </p>
            {sent && sent !== trimmed && (
              <p className="mt-2 text-[13px] text-muted">
                We put the lead count first so it’s read correctly.
              </p>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="text-sm font-semibold">What you get for each lead</h2>
            <p className="mt-2 text-sm text-muted">
              Business name, phone, email when one is found, website and its status, rating, review
              count, city, Google Maps listing and a ranking score.
            </p>
          </Card>
        </div>
      </form>
    </>
  )
}

import type { Job, JobStatus } from '@/api/types'
import { parseApiDate } from './format'

/** Pipeline stages in order, as written by app/worker/tasks.py. */
export const STAGES = [
  {
    key: 'planning',
    label: 'Plan',
    title: 'Understanding your request',
    detail: 'Turning your words into a search plan',
  },
  {
    key: 'scraping',
    label: 'Discover',
    title: 'Finding businesses',
    detail: 'Collecting matching places',
  },
  {
    key: 'processing',
    label: 'Filter',
    // The worker saves "verifying" only after verification has finished, so
    // "processing" is what we see while websites are being checked.
    title: 'Filtering and checking websites',
    detail: 'Removing closed or off-target results, then verifying websites',
  },
  {
    key: 'verifying',
    label: 'Verify',
    title: 'Verifying websites and contacts',
    detail: 'Visiting websites and collecting emails',
  },
  {
    key: 'scoring',
    label: 'Score',
    title: 'Scoring and ranking',
    detail: 'Ordering leads by rating and reviews',
  },
  {
    key: 'delivering',
    label: 'Deliver',
    title: 'Preparing your files',
    detail: 'Writing CSV and XLSX exports',
  },
] as const satisfies ReadonlyArray<{ key: JobStatus; [field: string]: string }>

export type StageKey = (typeof STAGES)[number]['key']
export type StageState = 'done' | 'current' | 'failed' | 'pending'

export const isTerminal = (status: JobStatus) => status === 'succeeded' || status === 'failed'
export const isActive = (status: JobStatus) => !isTerminal(status)

export const STATUS_LABELS: Record<JobStatus, string> = {
  queued: 'Queued',
  planning: 'Planning',
  scraping: 'Discovering',
  processing: 'Filtering',
  verifying: 'Verifying',
  scoring: 'Scoring',
  delivering: 'Delivering',
  succeeded: 'Completed',
  failed: 'Failed',
}

export function stageState(job: Pick<Job, 'status' | 'stage'>, stage: StageKey): StageState {
  if (job.status === 'succeeded') return 'done'
  const order = STAGES.map((s) => s.key) as string[]
  const index = order.indexOf(stage)
  // A failed job keeps `stage` at the step that broke (none if planning failed
  // while the job was being created).
  const reached = job.status === 'failed' ? (job.stage ?? 'planning') : job.status
  const reachedIndex = order.indexOf(reached)
  if (index < reachedIndex) return 'done'
  if (index > reachedIndex) return 'pending'
  return job.status === 'failed' ? 'failed' : 'current'
}

/** A job still queued after this long suggests the worker or queue is down. */
export const STUCK_QUEUE_MS = 45_000

export function isStuckInQueue(job: Pick<Job, 'status' | 'created_at'>, now = Date.now()): boolean {
  return job.status === 'queued' && now - parseApiDate(job.created_at).getTime() > STUCK_QUEUE_MS
}

/** Poll quickly at first, then back off for long-running searches. */
export function pollInterval(job: Pick<Job, 'created_at'>, now = Date.now()): number {
  const age = now - parseApiDate(job.created_at).getTime()
  if (age < 60_000) return 1_500
  if (age < 10 * 60_000) return 5_000
  return 15_000
}

/** Turns a raw worker error into something a customer can act on. */
export function explainFailure(error: string | null | undefined): { title: string; hint: string } {
  const text = error ?? ''
  const rules: Array<[RegExp, string, string]> = [
    [
      /queue_unavailable/i,
      'The job queue was unavailable',
      'The search never started. Try again in a moment.',
    ],
    [
      /LLM_API_KEY/i,
      'The AI planner isn’t set up on the server',
      'This is a server configuration problem. Please contact your administrator.',
    ],
    [
      /APIFY_TOKEN|Apify auth/i,
      'The lead data source isn’t set up on the server',
      'This is a server configuration problem. Please contact your administrator.',
    ],
    [
      /quota|billing/i,
      'The data provider’s quota is used up',
      'Your administrator needs to top up the data provider account.',
    ],
    [/rate limit/i, 'The data provider is busy', 'Wait a few minutes, then run the search again.'],
    [
      /timed?[ -]?out/i,
      'The search took too long',
      'Try a smaller number of leads or a more specific location.',
    ],
    [
      /invalid LLM output|validation error/i,
      'We couldn’t turn that request into a search',
      'Name one business type and a short location, such as “30 bakeries in Lahore”.',
    ],
    [/apify/i, 'The data provider couldn’t complete the search', 'Run the search again shortly.'],
  ]
  const match = rules.find(([pattern]) => pattern.test(text))
  if (match) return { title: match[1], hint: match[2] }
  return {
    title: 'Something went wrong while running this search',
    hint: 'Run it again. If it keeps failing, contact support with the details below.',
  }
}

/**
 * API types. Request/response shapes come from the generated OpenAPI types
 * (`npm run gen:api`). The backend declares `stats`, `query_plan` and
 * `verification` as free-form objects, so their fields are described here from
 * the code that writes them. Everything in them is optional on purpose.
 */
import type { components } from './schema'

type Schemas = components['schemas']

export type User = Schemas['UserOut']
export type TokenResponse = Schemas['TokenResponse']
export type RegisterRequest = Schemas['RegisterRequest']
export type LoginRequest = Schemas['LoginRequest']
export type Health = Schemas['HealthOut']
export type ApiLead = Schemas['LeadOut']

export type JobStatus =
  | 'queued'
  | 'planning'
  | 'scraping'
  | 'processing'
  | 'verifying'
  | 'scoring'
  | 'delivering'
  | 'succeeded'
  | 'failed'

/** app/services/filters.py + scorer.py */
export type JobStats = {
  scraped?: number
  after_closed?: number
  after_filter?: number
  dedupe_removed?: number
  qualified?: number
  with_email?: number
  with_phone?: number
  website_live?: number
  website_blocked?: number
}

/** app/schemas.py `LeadQuery` */
export type QueryPlan = {
  search_terms?: string[]
  location?: string
  filters?: {
    min_rating?: number | null
    min_reviews?: number
    no_website?: boolean | null
    categories_include?: string[]
    categories_exclude?: string[]
  }
  fields?: string[]
  count?: number
  sort?: 'rating_desc' | 'reviews_desc' | 'relevance'
}

export type Job = Omit<Schemas['JobOut'], 'status' | 'stage' | 'stats'> & {
  status: JobStatus
  stage?: JobStatus | null
  stats?: JobStats | null
}

export type JobDetail = Omit<Schemas['JobDetail'], 'status' | 'stage' | 'stats' | 'query_plan'> & {
  status: JobStatus
  stage?: JobStatus | null
  stats?: JobStats | null
  query_plan?: QueryPlan | null
}

export type WebsiteStatus =
  | 'NONE'
  | 'LIVE'
  | 'LIVE_FIXED'
  | 'DEAD'
  | 'BLOCKED'
  | 'UNREACHABLE'
  | 'TIMEOUT'
  | 'SOCIAL'
  | 'ERROR'

/** app/services/verifier.py */
export type LeadVerification = {
  website_status?: WebsiteStatus
  website_final_url?: string
  website_title?: string
  has_click_to_call?: boolean
  service_area?: boolean
  quote_path?: boolean
  email?: string | null
  emails_extra?: string[]
  phone_source?: 'google' | 'page' | null
  notes?: string[]
}

export type ExportFormat = 'csv' | 'xlsx'

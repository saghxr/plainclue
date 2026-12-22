/** Shapes copied from real responses of the backend in mock mode. */
import type { ApiLead, Job, JobDetail, User } from '@/api/types'

export const user: User = {
  id: '976b893b-9f48-4bee-a85f-5158cc4b8b80',
  email: 'ayesha@example.com',
  name: 'Ayesha Khan',
  credits: 100,
  created_at: '2026-12-22T00:01:35.619436',
}

export const job = (overrides: Partial<Job> = {}): Job => ({
  id: 'bc75d4cb-90fe-43f4-8a5b-8e0e3b4b4b4b',
  status: 'succeeded',
  stage: 'succeeded',
  progress: 100,
  query_raw: 'Find 12 bakeries in Lahore',
  stats: { scraped: 25, after_filter: 25, qualified: 2, with_email: 1, with_phone: 2 },
  created_at: '2026-12-22T00:01:35.674552',
  ...overrides,
})

export const jobDetail = (overrides: Partial<JobDetail> = {}): JobDetail => ({
  ...job(),
  error: null,
  query_plan: {
    search_terms: ['bakeries'],
    location: 'Lahore',
    filters: { min_rating: null, min_reviews: 0, no_website: null },
    count: 12,
    sort: 'rating_desc',
  },
  cost_credits: 12,
  output_dir: '/srv/data/outputs/bc75d4cb',
  started_at: '2026-12-22T00:01:35.952681',
  finished_at: '2026-12-22T00:01:36.095537',
  ...overrides,
})

export const leads: ApiLead[] = [
  {
    id: 1,
    position: 1,
    name: 'Sweet Crumb Bakery',
    phone: '+923001023',
    rating: '4.2',
    reviews: 310,
    city: 'Lahore',
    state: null,
    website: 'https://sweetcrumb.example/',
    email: 'hello@sweetcrumb.example',
    address: '1 Mall Road, Lahore',
    google_listing_url: 'https://maps.example/1',
    data: { categoryName: 'Bakery' },
    verification: { website_status: 'LIVE', phone_source: 'google', notes: [] },
    score: '24.1000000000',
  },
  {
    id: 2,
    position: 2,
    name: '=HYPERLINK("x") <img src=x onerror=alert(1)>',
    phone: '+923001099',
    rating: '4.9',
    reviews: 12,
    city: 'Kasur',
    state: null,
    website: 'javascript:alert(1)',
    email: null,
    data: { categoryName: 'Bakery', url: 'javascript:alert(2)' },
    verification: { website_status: 'NONE', notes: [] },
    score: '12.6000000000',
  },
]

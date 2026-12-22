import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { getToken } from '@/auth/tokenStore'
import { job, jobDetail, leads, user } from './fixtures'
import { fakeToken, mockApi, renderApp, type Handler } from './render'

const signedInApi = (extra: Record<string, Handler> = {}) =>
  mockApi({
    'GET /me': () => ({ body: user }),
    'GET /jobs': () => ({ body: [] }),
    ...extra,
  })

beforeEach(() => {
  // Render the desktop table rather than the phone cards.
  window.matchMedia = (query: string) =>
    ({
      matches: query.includes('min-width'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as unknown as MediaQueryList
})

describe('authentication', () => {
  it('sends signed-out visitors to login and back to where they were going', async () => {
    const calls = mockApi({
      'POST /auth/login': () => ({
        body: { access_token: fakeToken(), token_type: 'bearer', user },
      }),
      'GET /jobs': () => ({ body: [] }),
    })
    const { router } = renderApp('/downloads', { signedIn: false })
    const actor = userEvent.setup()

    await actor.type(await screen.findByLabelText('Email'), 'ayesha@example.com')
    await actor.type(screen.getByLabelText('Password'), 'correct-horse')
    await actor.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { name: 'Downloads' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/downloads')
    expect(calls.find((c) => c.path === '/auth/login')?.body).toEqual({
      email: 'ayesha@example.com',
      password: 'correct-horse',
    })
    expect(getToken()).not.toBeNull()
  })

  it('shows the backend’s reason when login fails', async () => {
    mockApi({
      'POST /auth/login': () => ({ status: 401, body: { detail: 'invalid_credentials' } }),
    })
    renderApp('/login', { signedIn: false })
    const actor = userEvent.setup()

    await actor.type(await screen.findByLabelText('Email'), 'ayesha@example.com')
    await actor.type(screen.getByLabelText('Password'), 'nope-nope')
    await actor.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.')
  })

  it('puts server validation errors next to their fields', async () => {
    mockApi({
      'POST /auth/register': () => ({
        status: 422,
        body: { detail: [{ loc: ['body', 'email'], msg: 'value is not a valid email address' }] },
      }),
    })
    renderApp('/signup', { signedIn: false })
    const actor = userEvent.setup()

    await actor.type(await screen.findByLabelText('Work email'), 'a@b.test')
    await actor.type(screen.getByLabelText('Password'), 'long-enough')
    await actor.click(screen.getByRole('button', { name: 'Create account' }))

    expect(await screen.findByText('Not a valid email address')).toBeInTheDocument()
    expect(screen.getByLabelText('Work email')).toHaveAttribute('aria-invalid', 'true')
  })

  it('signs out when the server rejects the token', async () => {
    mockApi({
      'GET /me': () => ({ status: 401, body: { detail: 'invalid_token' } }),
      'GET /jobs': () => ({ status: 401, body: { detail: 'invalid_token' } }),
    })
    const { router } = renderApp('/')
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(getToken()).toBeNull()
  })
})

describe('dashboard', () => {
  it('shows an error with a retry instead of endless placeholders', async () => {
    let attempts = 0
    signedInApi({
      'GET /jobs': () => (++attempts === 1 ? { status: 500 } : { body: [job()] }),
    })
    renderApp('/')
    const actor = userEvent.setup()

    await actor.click(await screen.findByRole('button', { name: 'Try again' }))
    const recent = await screen.findByRole('list', { name: 'Recent searches' })
    expect(within(recent).getByText(job().query_raw)).toBeInTheDocument()
  })
})

describe('AI lead search', () => {
  it('submits the estimated count first and opens the job', async () => {
    const calls = signedInApi({
      'POST /jobs': ({ body }) => ({
        status: 202,
        body: job({ status: 'queued', progress: 0, query_raw: (body as { query: string }).query }),
      }),
      [`GET /jobs/${job().id}`]: () => ({
        body: jobDetail({ status: 'queued', stage: null, progress: 0, finished_at: null }),
      }),
    })
    const { router } = renderApp('/search')
    const actor = userEvent.setup()

    await actor.type(
      await screen.findByLabelText('What leads do you need?'),
      'bakeries in Lahore with 4.5+ rating',
    )
    await actor.click(screen.getByRole('button', { name: '10' }))
    expect(screen.getByTestId('sent-query')).toHaveTextContent(
      '10 bakeries in Lahore with 4.5+ rating',
    )
    await actor.click(screen.getByRole('button', { name: 'Start search' }))

    expect(await screen.findByRole('heading', { name: 'Waiting to start' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(`/jobs/${job().id}`)
    expect(calls.filter((c) => c.method === 'POST')).toEqual([
      {
        method: 'POST',
        path: '/jobs',
        body: { query: '10 bakeries in Lahore with 4.5+ rating' },
      },
    ])
  })

  it('blocks a search the balance can’t cover', async () => {
    signedInApi({ 'GET /me': () => ({ body: { ...user, credits: 5 } }) })
    renderApp('/search')
    const actor = userEvent.setup()

    await actor.type(await screen.findByLabelText('What leads do you need?'), '20 gyms in Lahore')

    expect(await screen.findByText('Not enough credits')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start search' })).toBeDisabled()
    await actor.click(screen.getByRole('button', { name: 'Use 5 leads' }))
    expect(screen.getByLabelText('What leads do you need?')).toHaveValue('5 gyms in Lahore')
    expect(screen.getByRole('button', { name: 'Start search' })).toBeEnabled()
  })

  it('doesn’t warn about double charges when the queue refused the job', async () => {
    signedInApi({
      'POST /jobs': () => ({ status: 503, body: { detail: { error: 'queue_unavailable' } } }),
    })
    renderApp('/search')
    const actor = userEvent.setup()

    await actor.type(await screen.findByLabelText('What leads do you need?'), '5 gyms in Lahore')
    await actor.click(screen.getByRole('button', { name: 'Start search' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('You weren’t charged')
    expect(alert).not.toHaveTextContent('paying twice')
  })

  it('warns that a search may exist when the server fails', async () => {
    signedInApi({ 'POST /jobs': () => ({ status: 500 }) })
    renderApp('/search')
    const actor = userEvent.setup()

    await actor.type(await screen.findByLabelText('What leads do you need?'), '5 gyms in Lahore')
    await actor.click(screen.getByRole('button', { name: 'Start search' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('avoid paying twice')
    expect(screen.getByRole('link', { name: 'Check your searches' })).toHaveAttribute(
      'href',
      '/jobs',
    )
  })
})

describe('job progress', () => {
  it('explains a failed job and confirms the refund', async () => {
    signedInApi({
      [`GET /jobs/${job().id}`]: () => ({
        body: jobDetail({
          status: 'failed',
          stage: 'scraping',
          progress: 20,
          stats: null,
          error: 'APIFY_TOKEN is not configured; set MOCK_APIFY=1 or provide a token',
        }),
      }),
    })
    renderApp(`/jobs/${job().id}`)

    expect(
      await screen.findByRole('heading', {
        name: 'The lead data source isn’t set up on the server',
      }),
    ).toBeInTheDocument()
    expect(screen.getByText('Your 12 credits were refunded.')).toBeInTheDocument()
    const stages = screen.getByRole('list', { name: 'Pipeline stages' })
    expect(within(stages).getByText('Discover').closest('li')).toHaveTextContent('failed')
    expect(screen.getByRole('link', { name: 'Edit and run again' })).toBeInTheDocument()
  })

  it('has an empty state for a search that found nothing', async () => {
    signedInApi({
      [`GET /jobs/${job().id}`]: () => ({
        body: jobDetail({ stats: { scraped: 25, qualified: 0 } }),
      }),
    })
    renderApp(`/jobs/${job().id}`)

    expect(
      await screen.findByRole('heading', { name: 'No businesses matched' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'View leads' })).not.toBeInTheDocument()
  })

  it('handles an unknown job', async () => {
    signedInApi()
    renderApp('/jobs/does-not-exist')
    expect(await screen.findByRole('heading', { name: 'Search not found' })).toBeInTheDocument()
  })
})

describe('lead results', () => {
  const api = () =>
    signedInApi({
      [`GET /jobs/${job().id}`]: () => ({ body: jobDetail() }),
      [`GET /jobs/${job().id}/leads`]: () => ({ body: leads }),
    })
  const names = () =>
    within(screen.getByRole('table'))
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('button')[0]?.textContent)

  it('sorts and searches the table', async () => {
    api()
    renderApp(`/jobs/${job().id}/leads`)
    const actor = userEvent.setup()
    await screen.findByRole('table')

    expect(names()[0]).toBe('Sweet Crumb Bakery') // planner's rank order
    await actor.click(screen.getByRole('button', { name: 'Rating' }))
    expect(names()[0]).toContain('HYPERLINK') // 4.9 first
    expect(screen.getByRole('columnheader', { name: 'Rating' })).toHaveAttribute(
      'aria-sort',
      'descending',
    )

    await actor.type(screen.getByLabelText('Search leads'), 'sweetcrumb')
    await waitFor(() => expect(names()).toEqual(['Sweet Crumb Bakery']))
    await actor.clear(screen.getByLabelText('Search leads'))
    await actor.type(screen.getByLabelText('Search leads'), 'no such business')
    expect(await screen.findByRole('heading', { name: 'No leads match' })).toBeInTheDocument()
  })

  it('never turns hostile scraped values into markup or script links', async () => {
    api()
    const { container } = renderApp(`/jobs/${job().id}/leads`)
    await screen.findByRole('table')

    expect(container.querySelector('img')).toBeNull()
    const hrefs = [...container.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '')
    expect(hrefs.filter((href) => href.startsWith('javascript:'))).toEqual([])
    expect(hrefs).toContain('https://sweetcrumb.example/')
  })

  it('offers a retry when the leads can’t be loaded', async () => {
    let attempts = 0
    signedInApi({
      [`GET /jobs/${job().id}`]: () => ({ body: jobDetail() }),
      [`GET /jobs/${job().id}/leads`]: () => (++attempts === 1 ? { status: 500 } : { body: leads }),
    })
    renderApp(`/jobs/${job().id}/leads`)
    const actor = userEvent.setup()

    await actor.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('table')).toBeInTheDocument()
  })
})

/**
 * Renders the whole app at a path, with `fetch` answered from a small route
 * table. Responses mirror real ones captured from the backend.
 */
import { render } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { vi } from 'vitest'
import { createQueryClient } from '@/api/queryClient'
import { setToken } from '@/auth/tokenStore'
import { App } from '@/App'
import { routes } from '@/routes'

export type Handler = (request: {
  body: unknown
  url: URL
  headers: Record<string, string>
}) => { status?: number; body?: unknown } | Promise<{ status?: number; body?: unknown }>

export function mockApi(handlers: Record<string, Handler>) {
  const calls: Array<{ method: string; path: string; body: unknown }> = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), window.location.origin)
    const method = init.method ?? 'GET'
    const path = url.pathname.replace('/api/v1', '')
    const body = init.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ method, path, body })
    const handler = handlers[`${method} ${path}`]
    if (!handler) return Response.json({ detail: 'not_found' }, { status: 404 })
    const headers = init.headers as Record<string, string>
    const { status = 200, body: payload } = await handler({ body, url, headers })
    return Response.json(payload ?? null, { status })
  })
  vi.stubGlobal('fetch', fetchMock)
  return calls
}

/** A token the client treats as valid for another hour. */
export function fakeToken(expiresInSeconds = 3600): string {
  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds
  return `header.${btoa(JSON.stringify({ exp }))}.signature`
}

export function renderApp(path: string, { signedIn = true } = {}) {
  setToken(signedIn ? fakeToken() : null)
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  const queryClient = createQueryClient()
  queryClient.setDefaultOptions({ queries: { retry: false } })
  return { router, ...render(<App router={router} queryClient={queryClient} />) }
}

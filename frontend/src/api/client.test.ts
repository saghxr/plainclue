import { describe, expect, it, vi } from 'vitest'
import { setToken } from '@/auth/tokenStore'
import { apiJson, setUnauthorizedHandler } from './client'
import { ApiError, toApiError } from './errors'

describe('toApiError', () => {
  it.each([
    [402, { detail: { error: 'insufficient_credits' } }, 'insufficient_credits'],
    [409, { detail: 'email_already_registered' }, 'email_already_registered'],
    [404, { detail: 'not_found' }, 'not_found'],
  ])('reads the backend’s %i error shape', (status, body, code) => {
    const error = toApiError(status, body)
    expect(error).toMatchObject({ status, code })
    expect(error.message).not.toContain('HTTP')
  })

  it('collects validation messages by field', () => {
    const error = toApiError(422, {
      detail: [{ loc: ['body', 'query'], msg: 'String should have at least 5 characters' }],
    })
    expect(error.fieldErrors).toEqual({ query: 'String should have at least 5 characters' })
  })

  it('copes with a non-JSON server error', () => {
    expect(toApiError(502, null).message).toMatch(/server had a problem/)
  })
})

describe('apiRequest', () => {
  it('sends the bearer token and reports a rejected one', async () => {
    const onUnauthorized = vi.fn()
    setUnauthorizedHandler(onUnauthorized)
    setToken('the-token')
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({ detail: 'invalid_token' }, { status: 401 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(apiJson('/me')).rejects.toBeInstanceOf(ApiError)
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/me')
    expect(fetchMock.mock.calls[0]?.[1].headers.Authorization).toBe('Bearer the-token')
    expect(onUnauthorized).toHaveBeenCalledOnce()
  })

  it('turns a network failure into a readable error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(apiJson('/me')).rejects.toMatchObject({ status: 0, code: 'network_error' })
  })

  it('reports a timeout separately', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
          }),
      ),
    )
    await expect(apiJson('/me', { timeoutMs: 10 })).rejects.toMatchObject({ code: 'timeout' })
  })
})

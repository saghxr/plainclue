import { getToken } from '@/auth/tokenStore'
import { networkError, timeoutError, toApiError } from './errors'

const API_ROOT = `${(import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '')}/api/v1`

let onUnauthorized: () => void = () => {}

/** Called when the server rejects the current token. */
export function setUnauthorizedHandler(handler: () => void): void {
  onUnauthorized = handler
}

export type RequestOptions = {
  method?: 'GET' | 'POST'
  body?: unknown
  /** Send the bearer token (default). Login and register pass false. */
  auth?: boolean
  signal?: AbortSignal
  timeoutMs?: number
}

export async function apiRequest(path: string, options: RequestOptions = {}): Promise<Response> {
  const { method = 'GET', body, auth = true, signal, timeoutMs = 30_000 } = options

  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const token = auth ? getToken() : null
  if (token) headers.Authorization = `Bearer ${token}`

  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const forwardAbort = () => controller.abort()
  signal?.addEventListener('abort', forwardAbort)

  let response: Response
  try {
    response = await fetch(`${API_ROOT}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    })
  } catch (error) {
    if (signal?.aborted) throw error // cancelled by the caller, not a failure
    throw timedOut ? timeoutError() : networkError()
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', forwardAbort)
  }

  if (!response.ok) {
    const errorBody: unknown = await response.json().catch(() => null)
    // Only sign out if the rejected token is still the current one.
    if (response.status === 401 && token && token === getToken()) onUnauthorized()
    throw toApiError(response.status, errorBody)
  }
  return response
}

export async function apiJson<T>(path: string, options?: RequestOptions): Promise<T> {
  const response = await apiRequest(path, options)
  return (await response.json()) as T
}

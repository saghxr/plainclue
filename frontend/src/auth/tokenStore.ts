/**
 * Holds the bearer token. The backend issues no cookies, so the token has to be
 * readable by JavaScript; localStorage keeps the user signed in across tabs.
 */
const STORAGE_KEY = 'plainclue.token'

let memoryToken: string | null = null
const listeners = new Set<() => void>()

export function getToken(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return memoryToken // storage blocked (e.g. some private modes)
  }
}

export function setToken(token: string | null): void {
  memoryToken = token
  try {
    if (token) window.localStorage.setItem(STORAGE_KEY, token)
    else window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // memoryToken still works for this tab
  }
  listeners.forEach((listener) => listener())
}

export function subscribeToToken(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

/** Expiry from the JWT `exp` claim. Read only, not verified: the server does that. */
export function tokenExpiry(token: string): Date | null {
  try {
    const payload = token.split('.')[1]
    if (!payload) return null
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    const json = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))
    const { exp } = JSON.parse(json) as { exp?: unknown }
    return typeof exp === 'number' ? new Date(exp * 1000) : null
  } catch {
    return null
  }
}

export function isExpired(token: string, now = Date.now()): boolean {
  const expiry = tokenExpiry(token)
  return expiry !== null && expiry.getTime() <= now
}

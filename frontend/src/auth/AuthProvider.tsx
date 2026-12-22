import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { setUnauthorizedHandler } from '@/api/client'
import { queryKeys } from '@/api/queries'
import type { TokenResponse } from '@/api/types'
import { AuthContext, type SignOutReason } from './context'
import { getToken, isExpired, setToken, subscribeToToken, tokenExpiry } from './tokenStore'

const MAX_TIMER_MS = 2 ** 31 - 1

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const storedToken = useSyncExternalStore(subscribeToToken, getToken)
  const [signedOutByUser, setSignedOutByUser] = useState(false)
  const expiresAt = useMemo(() => (storedToken ? tokenExpiry(storedToken) : null), [storedToken])
  const isAuthenticated = storedToken !== null && !isExpired(storedToken)

  const signOut = useCallback(
    (reason: SignOutReason = 'user') => {
      if (getToken() === null) return
      setSignedOutByUser(reason === 'user')
      setToken(null)
      queryClient.clear()
      if (reason === 'expired') {
        toast.info('Your session expired. Please sign in again.', { id: 'session-expired' })
      }
    },
    [queryClient],
  )

  const signIn = useCallback(
    (response: TokenResponse) => {
      queryClient.clear()
      setSignedOutByUser(false)
      queryClient.setQueryData(queryKeys.me, response.user)
      setToken(response.access_token)
    },
    [queryClient],
  )

  useEffect(() => setUnauthorizedHandler(() => signOut('expired')), [signOut])

  // Sign out when the token's lifetime ends, without waiting for a 401. A token
  // that has already expired is cleared on the next tick.
  useEffect(() => {
    if (!expiresAt) return
    const delay = Math.min(Math.max(expiresAt.getTime() - Date.now(), 0), MAX_TIMER_MS)
    const timer = window.setTimeout(() => signOut('expired'), delay)
    return () => window.clearTimeout(timer)
  }, [expiresAt, signOut])

  // The account can change under us (sign out or sign in from another tab):
  // never show one account's cached data to another.
  const previousToken = useRef(storedToken)
  useEffect(() => {
    const previous = previousToken.current
    previousToken.current = storedToken
    if (!previous || previous === storedToken) return
    if (storedToken) void queryClient.resetQueries()
    else queryClient.clear()
  }, [storedToken, queryClient])

  const value = useMemo(
    () => ({ isAuthenticated, expiresAt, signedOutByUser, signIn, signOut }),
    [isAuthenticated, expiresAt, signedOutByUser, signIn, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

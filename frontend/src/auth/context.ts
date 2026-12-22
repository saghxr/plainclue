import { createContext, useContext } from 'react'
import type { TokenResponse } from '@/api/types'

export type SignOutReason = 'user' | 'expired'

export type AuthContextValue = {
  isAuthenticated: boolean
  /** Token expiry, for display on the settings page. */
  expiresAt: Date | null
  /** Set when the user chose to sign out, so no return URL is kept. */
  signedOutByUser: boolean
  signIn: (response: TokenResponse) => void
  signOut: (reason?: SignOutReason) => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>')
  return value
}

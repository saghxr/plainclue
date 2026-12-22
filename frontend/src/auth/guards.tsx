import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router'
import { useAuth } from './context'
import { safeNextPath } from './nextPath'

export function RequireAuth() {
  const { isAuthenticated, signedOutByUser } = useAuth()
  const location = useLocation()

  if (isAuthenticated) return <Outlet />

  const next = `${location.pathname}${location.search}`
  const to = signedOutByUser || next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`
  return <Navigate to={to} replace />
}

/** Login and signup: signed-in users go straight to where they were heading. */
export function AnonymousOnly() {
  const { isAuthenticated } = useAuth()
  const [params] = useSearchParams()
  if (isAuthenticated) return <Navigate to={safeNextPath(params.get('next'))} replace />
  return <Outlet />
}

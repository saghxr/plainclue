import * as Dialog from '@radix-ui/react-dialog'
import {
  Coins,
  CreditCard,
  Download,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings,
  Sparkles,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { Link, NavLink, Outlet, ScrollRestoration, useLocation } from 'react-router'
import { useMe } from '@/api/queries'
import { useAuth } from '@/auth/context'
import { Button } from '@/components/ui/Button'
import { buttonClass } from '@/components/ui/buttonClass'
import { Alert, Skeleton } from '@/components/ui/Feedback'
import { cn } from '@/lib/cn'
import { formatNumber, plural } from '@/lib/format'
import { isActive } from '@/lib/jobs'
import { Logo } from './Logo'
import { useJobNotifications } from './useJobNotifications'

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/search', label: 'AI lead search', icon: Sparkles, end: false },
  { to: '/jobs', label: 'Searches', icon: History, end: false },
  { to: '/downloads', label: 'Downloads', icon: Download, end: false },
  { to: '/billing', label: 'Credits & billing', icon: CreditCard, end: false },
  { to: '/settings', label: 'Settings', icon: Settings, end: false },
]

function initials(name: string | null | undefined, email: string): string {
  const source = name?.trim() || email
  const parts = source.split(/[\s@._-]+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '') + (name?.trim() ? (parts[1]?.[0] ?? '') : '')).toUpperCase() || '?'
}

function Sidebar({ running, onNavigate }: { running: number; onNavigate?: () => void }) {
  const me = useMe()
  const { signOut } = useAuth()

  return (
    <div className="flex h-full flex-col gap-4 p-4">
      <Link to="/" onClick={onNavigate} className="self-start rounded-lg px-1 py-1">
        <Logo />
      </Link>

      <Link to="/search" onClick={onNavigate} className={buttonClass('primary', 'md', 'w-full')}>
        <Search className="size-4" aria-hidden />
        New search
      </Link>

      <nav aria-label="Main" className="flex flex-col gap-0.5">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={onNavigate}
            className={({ isActive: current }) =>
              cn(
                'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                current
                  ? 'bg-brand-50 text-brand-800'
                  : 'text-ink-soft hover:bg-subtle hover:text-ink',
              )
            }
          >
            <Icon className="size-4.5" aria-hidden />
            {label}
            {to === '/jobs' && running > 0 && (
              <span className="ml-auto rounded-full bg-brand-600 px-1.5 text-xs font-semibold text-white tabular-nums">
                {running}
                <span className="sr-only"> running</span>
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="mt-auto space-y-3">
        <div className="rounded-xl border border-line bg-canvas p-3">
          <div className="flex items-center gap-2 text-sm text-muted">
            <Coins className="size-4 text-amber-600" aria-hidden />
            Credits left
          </div>
          {me.data ? (
            <p className="mt-1 font-display text-2xl font-semibold">
              {formatNumber(me.data.credits)}
            </p>
          ) : me.isError ? (
            <p className="mt-1 text-sm text-muted">Unavailable</p>
          ) : (
            <Skeleton className="mt-2 h-6 w-16" />
          )}
          <Link
            to="/billing"
            onClick={onNavigate}
            className="text-[13px] font-medium text-brand-700 hover:underline"
          >
            View usage
          </Link>
        </div>

        <div className="flex items-center gap-3 border-t border-line pt-3">
          <span
            aria-hidden
            className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800"
          >
            {me.data ? initials(me.data.name, me.data.email) : ''}
          </span>
          <div className="min-w-0 flex-1 text-sm">
            <p className="truncate font-medium">{me.data?.name || me.data?.email || '…'}</p>
            {me.data?.name && <p className="truncate text-xs text-muted">{me.data.email}</p>}
          </div>
          <Button variant="ghost" size="icon" onClick={() => signOut()} aria-label="Sign out">
            <LogOut className="size-4" aria-hidden />
          </Button>
        </div>
      </div>
    </div>
  )
}

export function AppShell() {
  const jobs = useJobNotifications()
  const me = useMe()
  const [menuOpen, setMenuOpen] = useState(false)
  const { pathname } = useLocation()
  const running = jobs.data?.filter((job) => isActive(job.status)).length ?? 0

  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-surface px-4 py-2 shadow-pop focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 hidden w-64 overflow-y-auto border-r border-line bg-surface lg:block">
        <Sidebar running={running} />
      </aside>

      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-surface/95 px-4 py-2.5 backdrop-blur lg:hidden">
        <Dialog.Root open={menuOpen} onOpenChange={setMenuOpen}>
          <Dialog.Trigger asChild>
            <Button variant="ghost" size="icon" aria-label="Open menu">
              <Menu className="size-5" aria-hidden />
            </Button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-40 animate-fade-in bg-ink/30" />
            <Dialog.Content
              aria-describedby={undefined}
              className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] animate-slide-in-left overflow-y-auto bg-surface shadow-pop"
            >
              <Dialog.Title className="sr-only">Menu</Dialog.Title>
              <Dialog.Close asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Close menu"
                  className="absolute top-4 right-3"
                >
                  <X className="size-5" aria-hidden />
                </Button>
              </Dialog.Close>
              <Sidebar running={running} onNavigate={() => setMenuOpen(false)} />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
        <Link to="/" className="rounded-lg">
          <Logo />
        </Link>
        <Link
          to="/billing"
          className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-sm font-semibold tabular-nums"
          aria-label={me.data ? `${plural(me.data.credits, 'credit')} left` : 'Credits'}
        >
          <Coins className="size-4 text-amber-600" aria-hidden />
          {me.data ? formatNumber(me.data.credits) : '–'}
        </Link>
      </header>

      <main id="main" className="lg:pl-64">
        <div
          className={cn(
            'mx-auto w-full px-4 py-6 sm:px-6 lg:px-10 lg:py-8',
            pathname.endsWith('/leads') ? 'max-w-[90rem]' : 'max-w-6xl',
          )}
        >
          {me.isError && (
            <Alert
              tone="warning"
              title="Can’t load your account"
              className="mb-6"
              action={
                <Button size="sm" variant="secondary" onClick={() => void me.refetch()}>
                  Retry
                </Button>
              }
            >
              Some information may be missing or out of date.
            </Alert>
          )}
          <Outlet />
        </div>
      </main>
      <ScrollRestoration />
    </div>
  )
}

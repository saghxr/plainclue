import { CircleCheck, CircleX, RefreshCw } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useHealth, useMe } from '@/api/queries'
import type { ExportFormat } from '@/api/types'
import { useAuth } from '@/auth/context'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { Alert, Skeleton } from '@/components/ui/Feedback'
import { SelectField, TextField } from '@/components/ui/Field'
import { PageHeader } from '@/components/ui/PageHeader'
import { formatDate, formatNumber } from '@/lib/format'
import { PAGE_SIZES, usePreferences } from '@/lib/preferences'

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-3 sm:grid-cols-[10rem_1fr] sm:gap-3">
      <dt className="text-muted">{term}</dt>
      <dd className="min-w-0 font-medium break-words">{children}</dd>
    </div>
  )
}

function ProfileCard() {
  const me = useMe()
  return (
    <Card>
      <CardHeader title="Profile" description="Your account details." />
      <dl className="divide-y divide-line px-5 pt-2 text-sm">
        <Row term="Name">
          {me.data ? me.data.name || 'Not set' : <Skeleton className="h-4 w-32" />}
        </Row>
        <Row term="Email">{me.data ? me.data.email : <Skeleton className="h-4 w-48" />}</Row>
        <Row term="Member since">
          {me.data ? formatDate(me.data.created_at) : <Skeleton className="h-4 w-24" />}
        </Row>
      </dl>
      <p className="border-t border-line px-5 py-3 text-[13px] text-muted">
        Changing your name, email or password isn’t supported yet.
      </p>
    </Card>
  )
}

function PreferencesCard() {
  const [preferences, setPreferences] = usePreferences()
  const [countDraft, setCountDraft] = useState<string | null>(null)
  const draftValue = Number(countDraft)
  const countError =
    countDraft !== null && !(Number.isInteger(draftValue) && draftValue >= 1 && draftValue <= 200)
      ? 'Enter a whole number from 1 to 200.'
      : null

  return (
    <Card>
      <CardHeader title="Preferences" description="Saved automatically on this device." />
      <div className="grid gap-4 p-5 sm:grid-cols-3">
        <TextField
          label="Default lead count"
          type="number"
          inputMode="numeric"
          min={1}
          max={200}
          value={countDraft ?? preferences.defaultLeadCount}
          error={countError}
          onChange={(event) => {
            setCountDraft(event.target.value)
            const value = Number(event.target.value)
            if (Number.isInteger(value) && value >= 1 && value <= 200) {
              setPreferences({ defaultLeadCount: value })
            }
          }}
          onBlur={() => setCountDraft(null)}
        />
        <SelectField
          label="Preferred download"
          value={preferences.defaultFormat}
          onChange={(event) =>
            setPreferences({ defaultFormat: event.target.value as ExportFormat })
          }
        >
          <option value="xlsx">Excel (XLSX)</option>
          <option value="csv">CSV</option>
        </SelectField>
        <SelectField
          label="Leads per page"
          value={preferences.pageSize}
          onChange={(event) => setPreferences({ pageSize: Number(event.target.value) })}
        >
          {PAGE_SIZES.map((size) => (
            <option key={size} value={size}>
              {formatNumber(size)}
            </option>
          ))}
        </SelectField>
      </div>
    </Card>
  )
}

function NotificationsCard() {
  const [preferences, setPreferences] = usePreferences()
  const supported = 'Notification' in window
  const [permission, setPermission] = useState(() =>
    supported ? Notification.permission : 'denied',
  )
  const enabled = preferences.notifyOnComplete && permission === 'granted'

  async function toggle() {
    if (enabled) {
      setPreferences({ notifyOnComplete: false })
      return
    }
    const result = permission === 'granted' ? 'granted' : await Notification.requestPermission()
    setPermission(result)
    setPreferences({ notifyOnComplete: result === 'granted' })
  }

  return (
    <Card>
      <CardHeader
        title="Notifications"
        description="Hear about finished searches while you work in another tab. The app must stay open."
        action={
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Browser notifications"
            disabled={!supported}
            onClick={() => void toggle()}
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${enabled ? 'bg-brand-600' : 'bg-line-strong'}`}
          >
            <span
              aria-hidden
              className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform ${enabled ? 'translate-x-5' : ''}`}
            />
          </button>
        }
      />
      <div className="px-5 py-4">
        {!supported ? (
          <p className="text-sm text-muted">This browser doesn’t support notifications.</p>
        ) : permission === 'denied' ? (
          <Alert tone="warning">
            Notifications are blocked for this site. Allow them in your browser settings to turn
            this on.
          </Alert>
        ) : (
          <p className="text-sm text-muted">{enabled ? 'Turned on.' : 'Turned off.'}</p>
        )}
      </div>
    </Card>
  )
}

function SessionCard() {
  const { expiresAt, signOut } = useAuth()
  return (
    <Card>
      <CardHeader title="Session" />
      <div className="flex flex-wrap items-center justify-between gap-3 p-5 text-sm">
        <p className="text-muted">
          {expiresAt
            ? `Signed in until ${expiresAt.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}. You’ll be asked to sign in again after that.`
            : 'You’re signed in.'}
        </p>
        <Button variant="secondary" onClick={() => signOut()}>
          Sign out
        </Button>
      </div>
    </Card>
  )
}

function StatusCard() {
  const health = useHealth()
  const checks: Array<[string, boolean | undefined]> = [
    ['API', health.data ? true : health.isError ? false : undefined],
    ['Database', health.data?.db ?? (health.isError ? false : undefined)],
    ['Job queue', health.data?.redis ?? (health.isError ? false : undefined)],
  ]
  return (
    <Card>
      <CardHeader
        title="System status"
        action={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void health.refetch()}
            loading={health.isFetching}
          >
            {!health.isFetching && <RefreshCw className="size-4" aria-hidden />}
            Check again
          </Button>
        }
      />
      <ul className="divide-y divide-line px-5 pt-2 pb-3 text-sm">
        {checks.map(([label, ok]) => (
          <li key={label} className="flex items-center justify-between py-2.5">
            {label}
            {ok === undefined ? (
              <Skeleton className="h-4 w-20" />
            ) : ok ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700">
                <CircleCheck className="size-4" aria-hidden />
                Operational
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-red-700">
                <CircleX className="size-4" aria-hidden />
                Unavailable
              </span>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Your profile and how PlainClue behaves for you." />
      <div className="space-y-6">
        <ProfileCard />
        <PreferencesCard />
        <NotificationsCard />
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <SessionCard />
          <StatusCard />
        </div>
      </div>
    </>
  )
}

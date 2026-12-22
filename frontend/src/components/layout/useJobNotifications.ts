import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { queryKeys, useJobs } from '@/api/queries'
import type { Job, JobStatus } from '@/api/types'
import { plural } from '@/lib/format'
import { isTerminal } from '@/lib/jobs'
import { usePreferences } from '@/lib/preferences'

function showBrowserNotification(title: string, body: string) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  if (document.visibilityState !== 'hidden') return
  try {
    new Notification(title, { body, icon: '/favicon.svg' })
  } catch {
    // Some mobile browsers only allow notifications from a service worker.
  }
}

/**
 * Watches the job list and announces searches that finish while the user is
 * elsewhere. Also refreshes the balance, since a failed job refunds credits.
 */
export function useJobNotifications() {
  const [{ notifyOnComplete }] = usePreferences()
  const jobs = useJobs({ pollInBackground: notifyOnComplete })
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const seen = useRef<Map<string, JobStatus> | null>(null)
  const pathnameRef = useRef(pathname)

  useEffect(() => {
    pathnameRef.current = pathname
  }, [pathname])

  useEffect(() => {
    if (!jobs.data) return
    const previous = seen.current
    seen.current = new Map(jobs.data.map((job) => [job.id, job.status]))
    if (!previous) return

    const announce = (job: Job) => {
      const succeeded = job.status === 'succeeded'
      const found = job.stats?.qualified
      const title = !succeeded
        ? 'Search failed'
        : found === undefined
          ? 'Search complete'
          : `Search complete: ${plural(found, 'lead')}`
      const body = succeeded ? job.query_raw : `${job.query_raw} · Your credits were refunded.`

      if (notifyOnComplete) showBrowserNotification(title, body)
      // The job's own pages already show the outcome.
      if (pathnameRef.current.startsWith(`/jobs/${job.id}`)) return
      const show = succeeded ? toast.success : toast.error
      show(title, {
        id: `job-${job.id}`,
        description: body,
        action: {
          label: succeeded ? 'View leads' : 'Details',
          onClick: () => navigate(succeeded ? `/jobs/${job.id}/leads` : `/jobs/${job.id}`),
        },
      })
    }

    for (const job of jobs.data) {
      const before = previous.get(job.id)
      if (!before || isTerminal(before) || !isTerminal(job.status)) continue
      void queryClient.invalidateQueries({ queryKey: queryKeys.me })
      void queryClient.invalidateQueries({ queryKey: queryKeys.job(job.id) })
      announce(job)
    }
  }, [jobs.data, notifyOnComplete, queryClient, navigate])

  return jobs
}

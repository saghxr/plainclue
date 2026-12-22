import type { ComponentType } from 'react'
import type { RouteObject } from 'react-router'
import { AnonymousOnly, RequireAuth } from '@/auth/guards'
import { AppShell } from '@/components/layout/AppShell'
import { KeyedByJob } from '@/components/layout/KeyedByJob'
import { RouteError } from '@/components/layout/RouteError'
import { Spinner } from '@/components/ui/Feedback'
import DashboardPage from '@/pages/DashboardPage'
import LoginPage from '@/pages/LoginPage'
import NotFoundPage from '@/pages/NotFoundPage'
import SignupPage from '@/pages/SignupPage'

type PageModule = () => Promise<{ default: ComponentType }>

// Pages past the first screen are loaded on demand.
const lazyPage = (load: PageModule) => async () => ({ Component: (await load()).default })

/** Like `lazyPage`, remounted per job so state never carries over to another one. */
const lazyJobPage = (load: PageModule) => async () => {
  const { default: Page } = await load()
  return { element: <KeyedByJob page={<Page />} /> }
}

export const routes: RouteObject[] = [
  {
    errorElement: <RouteError />,
    hydrateFallbackElement: (
      <div className="grid min-h-dvh place-items-center">
        <Spinner className="size-8" />
      </div>
    ),
    children: [
      {
        element: <AnonymousOnly />,
        children: [
          { path: '/login', element: <LoginPage /> },
          { path: '/signup', element: <SignupPage /> },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            path: '/',
            element: <AppShell />,
            children: [
              {
                // Keeps the navigation visible if a single page crashes.
                errorElement: <RouteError />,
                children: [
                  { index: true, element: <DashboardPage /> },
                  { path: 'search', lazy: lazyPage(() => import('@/pages/SearchPage')) },
                  { path: 'jobs', lazy: lazyPage(() => import('@/pages/JobsPage')) },
                  { path: 'jobs/:jobId', lazy: lazyJobPage(() => import('@/pages/JobPage')) },
                  {
                    path: 'jobs/:jobId/leads',
                    lazy: lazyJobPage(() => import('@/pages/LeadsPage')),
                  },
                  { path: 'downloads', lazy: lazyPage(() => import('@/pages/DownloadsPage')) },
                  { path: 'billing', lazy: lazyPage(() => import('@/pages/BillingPage')) },
                  { path: 'settings', lazy: lazyPage(() => import('@/pages/SettingsPage')) },
                ],
              },
            ],
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]

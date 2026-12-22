import { CircleAlert } from 'lucide-react'
import { useRouteError } from 'react-router'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/Feedback'

/** Shown when a page crashes while rendering. */
export function RouteError() {
  const error = useRouteError()
  console.error(error)
  return (
    <div className="grid min-h-[60dvh] place-items-center" role="alert">
      <EmptyState
        icon={CircleAlert}
        title="Something went wrong"
        description="This page hit an unexpected problem. Reloading usually fixes it."
        action={<Button onClick={() => window.location.reload()}>Reload</Button>}
      />
    </div>
  )
}

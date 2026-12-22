import { SearchX } from 'lucide-react'
import { Link } from 'react-router'
import { buttonClass } from '@/components/ui/buttonClass'
import { EmptyState } from '@/components/ui/Feedback'
import { useDocumentTitle } from '@/lib/useDocumentTitle'

export default function NotFoundPage() {
  useDocumentTitle('Page not found')
  return (
    <main className="grid min-h-[70dvh] place-items-center">
      <EmptyState
        icon={SearchX}
        title="Page not found"
        description="The link may be old or mistyped."
        action={
          <Link to="/" className={buttonClass('primary')}>
            Go to dashboard
          </Link>
        }
      />
    </main>
  )
}

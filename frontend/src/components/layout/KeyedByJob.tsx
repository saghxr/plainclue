import { Fragment, type ReactNode } from 'react'
import { useParams } from 'react-router'

/** Remounts the page when the job in the URL changes. */
export function KeyedByJob({ page }: { page: ReactNode }) {
  const { jobId } = useParams()
  return <Fragment key={jobId}>{page}</Fragment>
}

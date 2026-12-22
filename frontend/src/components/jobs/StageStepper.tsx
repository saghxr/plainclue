import { Check, LoaderCircle, X } from 'lucide-react'
import type { Job } from '@/api/types'
import { cn } from '@/lib/cn'
import { STAGES, stageState, type StageState } from '@/lib/jobs'

const STATE_TEXT: Record<StageState, string> = {
  done: 'done',
  current: 'in progress',
  failed: 'failed',
  pending: 'not started',
}

const dot: Record<StageState, string> = {
  done: 'border-brand-600 bg-brand-600 text-white',
  current: 'border-brand-600 bg-brand-50 text-brand-700',
  failed: 'border-red-600 bg-red-600 text-white',
  pending: 'border-line-strong bg-surface text-muted',
}

export function StageStepper({ job }: { job: Pick<Job, 'status' | 'stage'> }) {
  return (
    <ol aria-label="Pipeline stages" className="grid gap-3 sm:grid-cols-6 sm:gap-2">
      {STAGES.map((stage, index) => {
        const state = stageState(job, stage.key)
        return (
          <li
            key={stage.key}
            aria-current={state === 'current' ? 'step' : undefined}
            className="flex items-center gap-2.5 sm:flex-col sm:text-center"
          >
            <span
              className={cn(
                'grid size-7 shrink-0 place-items-center rounded-full border-2 text-xs font-semibold',
                dot[state],
              )}
              aria-hidden
            >
              {state === 'done' ? (
                <Check className="size-3.5" />
              ) : state === 'failed' ? (
                <X className="size-3.5" />
              ) : state === 'current' ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : (
                index + 1
              )}
            </span>
            <span
              className={cn('text-[13px] font-medium', state === 'pending' && 'text-muted')}
              title={stage.detail}
            >
              {stage.label}
              <span className="sr-only">: {STATE_TEXT[state]}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

import { cn } from '@/lib/cn'

export function Progress({
  value,
  label,
  active = false,
  tone = 'brand',
  className,
}: {
  value: number
  label: string
  /** Animated stripes while work is running. */
  active?: boolean
  tone?: 'brand' | 'success' | 'danger'
  className?: string
}) {
  const percent = Math.min(100, Math.max(0, Math.round(value)))
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className={cn('h-2 overflow-hidden rounded-full bg-subtle', className)}
    >
      <div
        className={cn(
          'h-full rounded-full transition-[width] duration-500',
          { brand: 'bg-brand-600', success: 'bg-emerald-500', danger: 'bg-red-500' }[tone],
          active && 'progress-stripes animate-stripes',
        )}
        // A sliver stays visible at 0% so a queued job doesn't look empty.
        style={{ width: `${Math.max(percent, active ? 3 : 0)}%` }}
      />
    </div>
  )
}

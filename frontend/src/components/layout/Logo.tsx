import { cn } from '@/lib/cn'

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
        <rect width="32" height="32" rx="9" className="fill-brand-600" />
        <circle cx="14.5" cy="14.5" r="6.5" fill="none" stroke="#fff" strokeWidth="2.6" />
        <path d="m19.5 19.5 4.5 4.5" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="14.5" cy="14.5" r="2" fill="#ffc53d" />
      </svg>
      <span className="font-display text-lg font-semibold tracking-tight">PlainClue</span>
    </span>
  )
}

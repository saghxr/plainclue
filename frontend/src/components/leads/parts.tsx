import { Check, Copy, ExternalLink, Star } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Badge, type BadgeTone } from '@/components/ui/Badge'
import { formatNumber } from '@/lib/format'
import { WEBSITE_STATUS_LABELS, websiteGroup, type LeadRow, type WebsiteGroup } from '@/lib/leads'

const WEBSITE_TONES: Record<WebsiteGroup, BadgeTone> = {
  live: 'success',
  none: 'neutral',
  social: 'info',
  problem: 'warning',
  unknown: 'neutral',
}

export function WebsiteBadge({ status }: { status: LeadRow['websiteStatus'] }) {
  if (!status) return <span className="text-muted">–</span>
  return <Badge tone={WEBSITE_TONES[websiteGroup(status)]}>{WEBSITE_STATUS_LABELS[status]}</Badge>
}

export function Rating({ value, reviews }: { value: number | null; reviews?: number | null }) {
  if (value === null) return <span className="text-muted">–</span>
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums">
      <Star className="size-3.5 fill-amber-400 text-amber-400" aria-hidden />
      <span className="sr-only">Rated </span>
      {value.toFixed(1)}
      {reviews != null && <span className="text-muted">({formatNumber(reviews)} reviews)</span>}
    </span>
  )
}

export function ExternalAnchor({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="inline-flex max-w-full items-center gap-1 rounded font-medium text-brand-700 hover:underline"
    >
      <span className="truncate">{children}</span>
      <ExternalLink className="size-3.5 shrink-0" aria-hidden />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  )
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1_500)
    } catch {
      toast.error('Couldn’t copy. Select the text and copy it manually.')
    }
  }

  return (
    <button
      type="button"
      onClick={() => void copy()}
      className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink"
      aria-label={copied ? `${label} copied` : `Copy ${label}`}
    >
      {copied ? (
        <Check className="size-4 text-emerald-600" aria-hidden />
      ) : (
        <Copy className="size-4" aria-hidden />
      )}
    </button>
  )
}

import * as Dialog from '@radix-ui/react-dialog'
import { MapPin, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { formatNumber } from '@/lib/format'
import type { LeadRow } from '@/lib/leads'
import { displayHost, mailtoHref, safeHttpUrl, telHref } from '@/lib/links'
import { CopyButton, ExternalAnchor, Rating, WebsiteBadge } from './parts'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-line px-5 py-4">
      <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{title}</h3>
      <div className="mt-2 space-y-2 text-sm">{children}</div>
    </section>
  )
}

function Contact({
  label,
  value,
  href,
  note,
}: {
  label: string
  value: string | null
  href: string | null
  note?: string
}) {
  if (!value) {
    return (
      <p className="flex justify-between gap-3">
        <span className="text-muted">{label}</span>
        <span className="text-muted">Not found</span>
      </p>
    )
  }
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted">{label}</span>
      <span className="flex min-w-0 items-center gap-1">
        <span className="min-w-0 text-right">
          {href ? (
            <a href={href} className="font-medium break-all text-brand-700 hover:underline">
              {value}
            </a>
          ) : (
            <span className="font-medium break-all">{value}</span>
          )}
          {note && <span className="block text-xs text-muted">{note}</span>}
        </span>
        <CopyButton value={value} label={label.toLowerCase()} />
      </span>
    </div>
  )
}

/** Side panel with everything known about one lead. */
export function LeadDetail({ lead, onClose }: { lead: LeadRow | null; onClose: () => void }) {
  const website = safeHttpUrl(lead?.website)
  const signals = lead
    ? [
        lead.signals.clickToCall && 'Click-to-call button',
        lead.signals.serviceArea && 'Lists a service area',
        lead.signals.quotePath && 'Has a quote or booking form',
      ].filter((signal): signal is string => Boolean(signal))
    : []

  return (
    <Dialog.Root open={lead !== null} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 animate-fade-in bg-ink/30" />
        <Dialog.Content className="fixed inset-y-0 right-0 z-50 w-full max-w-md animate-slide-in-right overflow-y-auto bg-surface shadow-pop">
          {lead && (
            <>
              <div className="flex items-start gap-3 px-5 pt-5 pb-4">
                <div className="min-w-0 flex-1">
                  <Dialog.Title className="font-display text-lg font-semibold break-words">
                    {lead.name}
                  </Dialog.Title>
                  <Dialog.Description className="text-sm text-muted">
                    {[lead.category, lead.city, lead.state].filter(Boolean).join(' · ') ||
                      'Lead details'}
                  </Dialog.Description>
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                    <Rating value={lead.rating} reviews={lead.reviews} />
                    {lead.score !== null && (
                      <span title="Rating weighted by number of reviews">
                        <Badge tone="brand">
                          Score {formatNumber(Math.round(lead.score * 10) / 10)}
                        </Badge>
                      </span>
                    )}
                  </div>
                </div>
                <Dialog.Close asChild>
                  <Button variant="ghost" size="icon" aria-label="Close lead details">
                    <X className="size-5" aria-hidden />
                  </Button>
                </Dialog.Close>
              </div>

              <Section title="Contact">
                <Contact
                  label="Phone"
                  value={lead.phone}
                  href={telHref(lead.phone)}
                  note={lead.phoneSource === 'page' ? 'Found on their website' : undefined}
                />
                <Contact label="Email" value={lead.email} href={mailtoHref(lead.email)} />
                {lead.extraEmails
                  .filter((email) => email !== lead.email)
                  .map((email) => (
                    <Contact
                      key={email}
                      label="Other email"
                      value={email}
                      href={mailtoHref(email)}
                    />
                  ))}
              </Section>

              <Section title="Website">
                <p className="flex items-center justify-between gap-3">
                  <span className="text-muted">Status</span>
                  <WebsiteBadge status={lead.websiteStatus} />
                </p>
                {website ? (
                  <p>
                    <ExternalAnchor href={website}>{displayHost(website)}</ExternalAnchor>
                  </p>
                ) : lead.website ? (
                  <p className="break-all">{lead.website}</p>
                ) : null}
                {lead.websiteTitle && <p className="text-muted">“{lead.websiteTitle}”</p>}
                {signals.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {signals.map((signal) => (
                      <Badge key={signal}>{signal}</Badge>
                    ))}
                  </div>
                )}
              </Section>

              <Section title="Location">
                <p className="flex gap-2">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
                  {lead.address ??
                    ([lead.city, lead.state].filter(Boolean).join(', ') || 'Unknown')}
                </p>
                {lead.mapsUrl && (
                  <p>
                    <ExternalAnchor href={lead.mapsUrl}>Open Google Maps listing</ExternalAnchor>
                  </p>
                )}
              </Section>

              {lead.notes.length > 0 && (
                <Section title="Verification notes">
                  <ul className="list-inside list-disc text-muted">
                    {lead.notes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                </Section>
              )}
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

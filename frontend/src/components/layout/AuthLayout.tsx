import { Check } from 'lucide-react'
import type { ReactNode } from 'react'
import { STAGES } from '@/lib/jobs'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { Logo } from './Logo'

const HIGHLIGHTS = [
  'Ask in plain English: business type, place and filters',
  'Websites checked and contact emails collected',
  'Scored results you can search, sort and export to CSV or XLSX',
]

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string
  subtitle: string
  children: ReactNode
  footer: ReactNode
}) {
  useDocumentTitle(title)
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.05fr]">
      <main className="flex flex-col px-5 py-6 sm:px-10">
        <Logo />
        <div className="m-auto w-full max-w-sm py-10">
          <h1 className="text-3xl font-semibold">{title}</h1>
          <p className="mt-2 text-muted">{subtitle}</p>
          <div className="mt-8">{children}</div>
          <div className="mt-6 text-sm text-muted">{footer}</div>
        </div>
      </main>

      <aside className="relative hidden overflow-hidden bg-brand-900 text-white lg:flex lg:items-center lg:justify-center">
        <div
          aria-hidden
          className="absolute inset-0 bg-[radial-gradient(circle_at_18%_15%,rgb(150_121_241/0.55),transparent_45%),radial-gradient(circle_at_85%_90%,rgb(255_197_61/0.22),transparent_40%)]"
        />
        <div className="relative max-w-md px-10 py-12">
          <h2 className="font-display text-3xl leading-tight font-semibold">
            Describe your ideal customer. Get a lead list you can act on.
          </h2>
          <ul className="mt-8 space-y-3">
            {HIGHLIGHTS.map((item) => (
              <li key={item} className="flex gap-3 text-brand-100">
                <Check className="mt-0.5 size-5 shrink-0 text-amber-300" aria-hidden />
                {item}
              </li>
            ))}
          </ul>
          <div className="mt-10 rounded-2xl border border-white/15 bg-white/10 p-5 backdrop-blur">
            <p className="text-sm font-medium text-brand-100">What happens to every search</p>
            <ol className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              {STAGES.map((stage, index) => (
                <li key={stage.key} className="flex items-center gap-2.5">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-white/15 text-xs font-semibold">
                    {index + 1}
                  </span>
                  {stage.label}
                </li>
              ))}
            </ol>
          </div>
        </div>
      </aside>
    </div>
  )
}

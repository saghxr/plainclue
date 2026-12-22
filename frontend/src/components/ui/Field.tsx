import { useId, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { inputClass } from './inputClass'

type FieldProps = {
  label: ReactNode
  hint?: ReactNode
  error?: string | null
  /** Extra content on the label row, e.g. "Forgot?" links. */
  trailing?: ReactNode
}

function Messages({ id, hint, error }: { id: string; hint?: ReactNode; error?: string | null }) {
  if (error) {
    return (
      <p id={id} className="mt-1.5 text-[13px] text-red-700">
        {error}
      </p>
    )
  }
  return hint ? (
    <p id={id} className="mt-1.5 text-[13px] text-muted">
      {hint}
    </p>
  ) : null
}

export function TextField({
  label,
  hint,
  error,
  trailing,
  className,
  adornment,
  ...props
}: FieldProps & ComponentProps<'input'> & { adornment?: ReactNode }) {
  const id = useId()
  const messageId = `${id}-message`
  return (
    <div className={className}>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {trailing}
      </div>
      <div className="relative">
        <input
          {...props}
          id={id}
          className={cn(inputClass, adornment && 'pr-11')}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? messageId : undefined}
        />
        {adornment && (
          <div className="absolute inset-y-0 right-1 flex items-center">{adornment}</div>
        )}
      </div>
      <Messages id={messageId} hint={hint} error={error} />
    </div>
  )
}

export function SelectField({
  label,
  hint,
  error,
  trailing,
  className,
  children,
  ...props
}: FieldProps & ComponentProps<'select'>) {
  const id = useId()
  const messageId = `${id}-message`
  return (
    <div className={className}>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {trailing}
      </div>
      <select
        {...props}
        id={id}
        className={cn(inputClass, 'pr-8')}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? messageId : undefined}
      >
        {children}
      </select>
      <Messages id={messageId} hint={hint} error={error} />
    </div>
  )
}

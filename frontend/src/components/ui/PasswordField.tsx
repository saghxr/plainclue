import { Eye, EyeOff } from 'lucide-react'
import { useState, type ComponentProps } from 'react'
import { TextField } from './Field'

type Props = Omit<ComponentProps<typeof TextField>, 'type' | 'adornment'>

export function PasswordField(props: Props) {
  const [visible, setVisible] = useState(false)
  return (
    <TextField
      {...props}
      type={visible ? 'text' : 'password'}
      adornment={
        <button
          type="button"
          className="rounded-md p-2 text-muted hover:text-ink"
          onClick={() => setVisible((value) => !value)}
          aria-label="Show password"
          aria-pressed={visible}
        >
          {visible ? (
            <EyeOff className="size-4" aria-hidden />
          ) : (
            <Eye className="size-4" aria-hidden />
          )}
        </button>
      }
    />
  )
}

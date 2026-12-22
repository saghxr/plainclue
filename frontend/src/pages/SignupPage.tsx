import { useMutation } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { api } from '@/api/endpoints'
import { ApiError, errorMessage } from '@/api/errors'
import { useAuth } from '@/auth/context'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { Button } from '@/components/ui/Button'
import { Alert } from '@/components/ui/Feedback'
import { TextField } from '@/components/ui/Field'
import { PasswordField } from '@/components/ui/PasswordField'
import { isEmail } from '@/lib/validation'

type Errors = { name?: string; email?: string; password?: string }

export default function SignupPage() {
  const { signIn } = useAuth()
  const [params] = useSearchParams()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const register = useMutation({ mutationFn: api.register, onSuccess: signIn })

  const apiError = register.error instanceof ApiError ? register.error : null
  const emailTaken = apiError?.code === 'email_already_registered'
  const serverErrors: Errors = apiError?.fieldErrors ?? {}
  const next = params.get('next')
  const loginHref = next ? `/login?next=${encodeURIComponent(next)}` : '/login'

  function submit(event: FormEvent) {
    event.preventDefault()
    const found: Errors = {}
    if (!isEmail(email)) found.email = 'Enter a valid email address.'
    if (password.length < 8) found.password = 'Use at least 8 characters.'
    else if (password.length > 128) found.password = 'Use 128 characters or fewer.'
    setErrors(found)
    register.reset()
    if (Object.keys(found).length === 0) {
      register.mutate({ email: email.trim(), password, name: name.trim() || null })
    }
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Turn a plain-language request into a verified lead list."
      footer={
        <>
          Already have an account?{' '}
          <Link to={loginHref} className="font-medium text-brand-700 hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        {register.isError && !emailTaken && Object.keys(serverErrors).length === 0 && (
          <Alert tone="danger">{errorMessage(register.error)}</Alert>
        )}
        <TextField
          label="Name"
          hint="Optional"
          name="name"
          autoComplete="name"
          maxLength={200}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={errors.name ?? serverErrors.name}
        />
        <TextField
          label="Work email"
          type="email"
          name="email"
          autoComplete="email"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value)
            if (emailTaken) register.reset()
          }}
          error={
            errors.email ??
            serverErrors.email ??
            (emailTaken ? 'An account with this email already exists. Sign in instead.' : null)
          }
          placeholder="you@company.com"
          required
        />
        <PasswordField
          label="Password"
          name="password"
          autoComplete="new-password"
          hint="At least 8 characters"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password ?? serverErrors.password}
          required
        />
        <Button type="submit" size="lg" className="w-full" loading={register.isPending}>
          Create account
        </Button>
      </form>
    </AuthLayout>
  )
}

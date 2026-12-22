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

export default function LoginPage() {
  const { signIn } = useAuth()
  const [params] = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({})
  const login = useMutation({ mutationFn: api.login, onSuccess: signIn })
  const serverErrors = login.error instanceof ApiError ? login.error.fieldErrors : {}

  function submit(event: FormEvent) {
    event.preventDefault()
    const next: typeof errors = {}
    if (!isEmail(email)) next.email = 'Enter a valid email address.'
    if (!password) next.password = 'Enter your password.'
    setErrors(next)
    login.reset()
    if (Object.keys(next).length === 0) login.mutate({ email: email.trim(), password })
  }

  const next = params.get('next')

  return (
    <AuthLayout
      title="Sign in"
      subtitle="Welcome back. Your lead searches are waiting."
      footer={
        <>
          New to PlainClue?{' '}
          <Link
            to={next ? `/signup?next=${encodeURIComponent(next)}` : '/signup'}
            className="font-medium text-brand-700 hover:underline"
          >
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        {login.isError && Object.keys(serverErrors).length === 0 && (
          <Alert tone="danger">{errorMessage(login.error)}</Alert>
        )}
        <TextField
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={errors.email ?? serverErrors.email}
          placeholder="you@company.com"
          required
        />
        <PasswordField
          label="Password"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password ?? serverErrors.password}
          required
        />
        <Button type="submit" size="lg" className="w-full" loading={login.isPending}>
          Sign in
        </Button>
      </form>
    </AuthLayout>
  )
}

/**
 * Every API failure becomes an `ApiError`. The backend's `detail` comes in three
 * shapes: a string code, `{ error: code }` (402), or a FastAPI validation array.
 */
export class ApiError extends Error {
  /** HTTP status, or 0 when the server could not be reached. */
  readonly status: number
  /** Machine-readable backend code such as `invalid_credentials`. */
  readonly code: string | null
  /** Validation messages keyed by request field. */
  readonly fieldErrors: Record<string, string>

  constructor(
    message: string,
    options: { status: number; code?: string | null; fieldErrors?: Record<string, string> },
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = options.status
    this.code = options.code ?? null
    this.fieldErrors = options.fieldErrors ?? {}
  }
}

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'Email or password is incorrect.',
  email_already_registered: 'An account with this email already exists.',
  invalid_token: 'Your session has expired. Please sign in again.',
  insufficient_credits: 'You don’t have enough credits for this search.',
  not_found: 'We couldn’t find that. It may belong to another account.',
  job_not_ready: 'This search hasn’t finished yet.',
  file_not_found: 'That file is no longer available on the server.',
  queue_unavailable:
    'The job queue is unavailable, so the search didn’t run. You weren’t charged. Try again shortly.',
}

const UNREACHABLE = 'Can’t reach the server. Check your connection and try again.'

export function networkError(): ApiError {
  return new ApiError(UNREACHABLE, { status: 0, code: 'network_error' })
}

export function timeoutError(): ApiError {
  return new ApiError('The server took too long to respond. Please try again.', {
    status: 0,
    code: 'timeout',
  })
}

type ValidationItem = { loc?: unknown[]; msg?: unknown }

export function toApiError(status: number, body: unknown): ApiError {
  const detail = (body as { detail?: unknown } | null)?.detail

  if (Array.isArray(detail)) {
    const fieldErrors: Record<string, string> = {}
    for (const item of detail as ValidationItem[]) {
      // loc is like ["body", "email"]
      const field = String(item.loc?.at(-1) ?? 'request')
      const message = String(item.msg ?? 'Invalid value').replace(
        /^value is not a valid /i,
        'Not a valid ',
      )
      fieldErrors[field] ??= message
    }
    const first = Object.entries(fieldErrors)[0]
    return new ApiError(first ? `${first[0]}: ${first[1]}` : 'Please check your input.', {
      status,
      code: 'validation_error',
      fieldErrors,
    })
  }

  const code =
    typeof detail === 'string'
      ? detail
      : typeof (detail as { error?: unknown } | undefined)?.error === 'string'
        ? (detail as { error: string }).error
        : null

  if (code && MESSAGES[code]) return new ApiError(MESSAGES[code], { status, code })
  if (status >= 500) {
    return new ApiError('The server had a problem. Please try again in a moment.', { status, code })
  }
  return new ApiError(`The request failed (HTTP ${status}).`, { status, code })
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message
  return 'Something went wrong. Please try again.'
}

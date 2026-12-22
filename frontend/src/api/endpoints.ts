/** One function per backend route. No route here that the backend doesn't serve. */
import { apiJson, apiRequest } from './client'
import type {
  ApiLead,
  ExportFormat,
  Health,
  Job,
  JobDetail,
  LoginRequest,
  RegisterRequest,
  TokenResponse,
  User,
} from './types'

const LEADS_PAGE_SIZE = 500 // backend maximum

const jobPath = (jobId: string) => `/jobs/${encodeURIComponent(jobId)}`

export const api = {
  register: (body: RegisterRequest) =>
    apiJson<TokenResponse>('/auth/register', { method: 'POST', body, auth: false }),

  login: (body: LoginRequest) =>
    apiJson<TokenResponse>('/auth/login', { method: 'POST', body, auth: false }),

  me: (signal?: AbortSignal) => apiJson<User>('/me', { signal }),

  health: (signal?: AbortSignal) => apiJson<Health>('/healthz', { auth: false, signal }),

  listJobs: (signal?: AbortSignal) => apiJson<Job[]>('/jobs', { signal }),

  getJob: (jobId: string, signal?: AbortSignal) => apiJson<JobDetail>(jobPath(jobId), { signal }),

  // The server plans the query before answering (an LLM call with retries), so
  // allow plenty of time: giving up early could lead to a duplicate, paid search.
  createJob: (query: string) =>
    apiJson<Job>('/jobs', { method: 'POST', body: { query }, timeoutMs: 240_000 }),

  async getAllLeads(jobId: string, signal?: AbortSignal): Promise<ApiLead[]> {
    const leads: ApiLead[] = []
    // A job holds at most 200 leads today, so this is normally a single request.
    for (let offset = 0; ; offset += LEADS_PAGE_SIZE) {
      const page = await apiJson<ApiLead[]>(
        `${jobPath(jobId)}/leads?limit=${LEADS_PAGE_SIZE}&offset=${offset}`,
        { signal },
      )
      leads.push(...page)
      if (page.length < LEADS_PAGE_SIZE) return leads
    }
  },

  async downloadExport(jobId: string, format: ExportFormat): Promise<Blob> {
    const response = await apiRequest(`${jobPath(jobId)}/download?format=${format}`, {
      timeoutMs: 120_000,
    })
    return response.blob()
  },
}

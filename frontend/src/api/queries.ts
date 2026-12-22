/** TanStack Query hooks: cache keys and the polling policy live here. */
import {
  queryOptions,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { isActive, isTerminal, pollInterval } from '@/lib/jobs'
import { toLeadRow } from '@/lib/leads'
import { api } from './endpoints'
import { ApiError } from './errors'
import type { ApiLead, Job } from './types'

export const queryKeys = {
  me: ['me'] as const,
  health: ['health'] as const,
  jobs: ['jobs'] as const,
  job: (jobId: string) => ['job', jobId] as const,
  leads: (jobId: string) => ['leads', jobId] as const,
}

export function useMe(enabled = true) {
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: ({ signal }) => api.me(signal),
    staleTime: 30_000,
    enabled,
  })
}

export function useHealth() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: ({ signal }) => api.health(signal),
    staleTime: 15_000,
    refetchInterval: 30_000,
    retry: false,
  })
}

/** All of the user's jobs; polls while any are still running. */
export function useJobs(options: { pollInBackground?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.jobs,
    queryFn: ({ signal }) => api.listJobs(signal),
    refetchInterval: (query) => {
      const running = query.state.data?.filter((job) => isActive(job.status)) ?? []
      return running.length ? Math.min(...running.map((job) => pollInterval(job))) * 2 : false
    },
    refetchIntervalInBackground: options.pollInBackground,
  })
}

function jobOptions(jobId: string) {
  return queryOptions({
    queryKey: queryKeys.job(jobId),
    queryFn: ({ signal }) => api.getJob(jobId, signal),
    // A finished job never changes again.
    staleTime: (query) => (query.state.data && isTerminal(query.state.data.status) ? Infinity : 0),
    retry: (failures, error) =>
      !(error instanceof ApiError && error.status === 404) && failures < 2,
  })
}

/** One job; polls until it reaches a final state. */
export function useJob(jobId: string) {
  return useQuery({
    ...jobOptions(jobId),
    refetchInterval: (query) => {
      const job = query.state.data
      return job && !isTerminal(job.status) ? pollInterval(job) : false
    },
  })
}

/** Details for several jobs (the list endpoint omits `cost_credits`). */
export function useJobDetails(jobIds: string[]) {
  return useQueries({ queries: jobIds.map((jobId) => jobOptions(jobId)) })
}

const toLeadRows = (leads: ApiLead[]) => leads.map(toLeadRow)

export function useLeads(jobId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.leads(jobId),
    queryFn: ({ signal }) => api.getAllLeads(jobId, signal),
    select: toLeadRows,
    enabled,
    staleTime: Infinity, // leads are written once, when the job succeeds
  })
}

export function useCreateJob() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (query: string) => api.createJob(query),
    onSuccess: (job) => {
      // Show it immediately so the completion watcher sees its first state.
      queryClient.setQueryData<Job[]>(queryKeys.jobs, (jobs) => (jobs ? [job, ...jobs] : jobs))
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs })
    },
    // A failed submit can still leave a job behind (e.g. queue unavailable).
    onError: () => queryClient.invalidateQueries({ queryKey: queryKeys.jobs }),
    // Credits are held on success and unchanged on failure; refresh either way.
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.me }),
  })
}

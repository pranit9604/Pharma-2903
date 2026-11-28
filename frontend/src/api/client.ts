import type {
  AuditLogPage, AuthUser, Batch, BatchStatus, ChainVerification, Page, Patient, PatientCreate,
  Reading, ReadingCreate, RecallResult, Site, TokenOut, TrialGroup, TrialSummary,
} from '../types'

const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '/api'

let accessToken: string | null = null
let onUnauthorized: (() => void) | null = null

export const setAccessToken = (token: string | null) => { accessToken = token }
/** Called when the API rejects the token (expired, revoked, account disabled). */
export const setUnauthorizedHandler = (fn: (() => void) | null) => { onUnauthorized = fn }

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

type Query = Record<string, string | number | undefined | null>

function qs(params?: Query): string {
  if (!params) return ''
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
  return entries.length ? '?' + new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString() : ''
}

function formatDetail(detail: unknown): string {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    // FastAPI/Pydantic validation errors: [{loc: [...], msg: "..."}]
    return detail
      .map((d: { loc?: (string | number)[]; msg?: string }) =>
        `${(d.loc ?? []).filter((p) => p !== 'body').join('.')}: ${d.msg ?? 'invalid'}`)
      .join('; ')
  }
  return 'Request failed'
}

async function request<T>(path: string, init: RequestInit = {}, { auth = true } = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`

  let res: Response
  try {
    res = await fetch(BASE + path, { ...init, headers: { ...headers, ...init.headers } })
  } catch {
    throw new ApiError(0, 'Cannot reach the API server. Is the backend running on port 8000?')
  }
  if (!res.ok) {
    let detail: unknown = res.statusText
    try { detail = (await res.json()).detail } catch { /* non-JSON error body */ }
    if (res.status === 401 && auth) onUnauthorized?.()
    throw new ApiError(res.status, formatDetail(detail))
  }
  return res.json() as Promise<T>
}

const post = <T>(path: string, body: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(body) })

export const api = {
  login: (username: string, password: string) =>
    request<TokenOut>('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }, { auth: false }),
  me: () => request<AuthUser>('/auth/me'),
  health: () => request<{ status: string; postgres_version: string }>('/health', {}, { auth: false }),
  sites: () => request<Site[]>('/sites'),

  patients: (p: { hospital_site?: string; trial_group?: TrialGroup | ''; limit?: number } = {}) =>
    request<Page<Patient>>('/patients' + qs(p)),
  createPatient: (body: PatientCreate) => post<Patient>('/patients', body),

  readings: (p: { patient_code?: string; limit?: number } = {}) => request<Page<Reading>>('/readings' + qs(p)),
  createReading: (body: ReadingCreate) => post<Reading>('/readings', body),

  trialSummary: (hospital_site?: string) =>
    request<TrialSummary>('/analytics/trial-summary' + qs({ hospital_site })),

  batches: (p: { hospital_site?: string; status?: BatchStatus | '' } = {}) =>
    request<Page<Batch>>('/supply-chain/batches' + qs(p)),
  /** `password` is the electronic signature: the signer re-enters it for this action. */
  recallBatch: (batchNumber: string, reason: string, password: string) =>
    request<RecallResult>(`/supply-chain/batches/${encodeURIComponent(batchNumber)}/recall`, {
      method: 'PATCH',
      body: JSON.stringify({ reason, password }),
    }),

  auditLogs: (p: { table_name?: string; action?: string; after_id?: number; before_id?: number; limit?: number } = {}) =>
    request<AuditLogPage>('/audit-logs' + qs(p)),
  verifyChain: () => request<ChainVerification>('/audit-logs/verify'),
}

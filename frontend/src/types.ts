// Mirrors the Pydantic response models in backend/app/schemas

export type TrialGroup = 'ACTIVE_DRUG' | 'PLACEBO'
export type BatchStatus = 'IN_TRANSIT' | 'DELIVERED' | 'RECALLED'
export type Severity = 'MILD' | 'MODERATE' | 'SEVERE'
export type AuditAction = 'INSERT' | 'UPDATE' | 'DELETE'
export type Role = 'INVESTIGATOR' | 'QA_MANAGER' | 'AUDITOR'

export interface AuthUser {
  username: string
  full_name: string
  role: Role
  site_code: string | null
}

export interface TokenOut {
  access_token: string
  token_type: 'bearer'
  expires_in: number
  user: AuthUser
}

export interface Page<T> {
  items: T[]
  total: number
  limit: number
  offset: number
}

export interface Site {
  site_code: string
  site_name: string
  city: string
  country: string
  timezone: string
}

export interface Patient {
  id: string
  patient_code: string
  hospital_site: string
  trial_group: TrialGroup
  enrolled_at: string
  created_at: string
}

export interface PatientCreate {
  patient_code?: string
  hospital_site: string
  trial_group: TrialGroup
  enrolled_at?: string
}

export interface AdverseEvent {
  term: string
  severity: Severity
  serious: boolean
}

export interface Vitals {
  bp: { systolic: number; diastolic: number }
  heart_rate: number
  wbc_count: number
  adverse_events: AdverseEvent[]
}

export interface Reading {
  id: string
  patient_id: string
  patient_code: string
  recorded_at: string
  recorded_by: string
  vitals: Vitals
  created_at: string
}

export interface ReadingCreate {
  patient_code: string
  recorded_at?: string
  vitals: Vitals
}

export interface TrialGroupSummary {
  trial_group: TrialGroup
  patients: number
  readings: number
  avg_wbc_count: number | null
  avg_heart_rate: number | null
  avg_systolic: number | null
  avg_diastolic: number | null
  adverse_events: number
  serious_adverse_events: number
  patients_with_adverse_events: number
  adverse_events_per_patient: number | null
}

export interface TrialSummary {
  generated_at: string
  hospital_site: string | null
  groups: TrialGroupSummary[]
  total_patients: number
  total_readings: number
}

export interface Batch {
  batch_number: string
  drug_name: string
  quantity_units: number
  manufacturing_date: string
  expiry_date: string
  storage_temp_celsius: string
  hospital_site: string
  status: BatchStatus
  recall_reason: string | null
  recalled_at: string | null
  recalled_by: string | null
  updated_at: string
  days_to_expiry: number
}

export interface AffectedSite {
  site_code: string
  site_name: string
  city: string
  country: string
  enrolled_patients: number
}

export interface RecallResult {
  batch: Batch
  affected_sites: AffectedSite[]
  message: string
}

export interface AuditLog {
  id: number
  table_name: string
  record_id: string
  action: AuditAction
  old_data: Record<string, unknown> | null
  new_data: Record<string, unknown> | null
  changed_fields: string[] | null
  changed_by: string
  app_user: string | null
  changed_at: string
  row_hash: string
}

export interface AuditLogPage {
  items: AuditLog[]
  latest_id: number | null
}

export interface ChainVerification {
  intact: boolean
  checked_rows: number
  problems: { audit_id: number; problem: string }[]
  verified_at: string
}

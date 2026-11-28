import type { AuthUser, Role } from '../types'

/**
 * UI-side mirror of the API's role guards (backend/app/api/deps.py).
 * This only decides what to show. The API enforces every rule on its own.
 */
export const ROLE_LABEL: Record<Role, string> = {
  INVESTIGATOR: 'Investigator',
  QA_MANAGER: 'QA Manager',
  AUDITOR: 'Auditor',
}

const has = (u: AuthUser | null, ...roles: Role[]) => !!u && roles.includes(u.role)

export const can = {
  enrolPatients: (u: AuthUser | null) => has(u, 'INVESTIGATOR'),
  recordVitals: (u: AuthUser | null) => has(u, 'INVESTIGATOR'),
  viewClinicalData: (u: AuthUser | null) => has(u, 'INVESTIGATOR', 'AUDITOR'),
  recallBatches: (u: AuthUser | null) => has(u, 'QA_MANAGER'),
  viewAuditTrail: (u: AuthUser | null) => has(u, 'QA_MANAGER', 'AUDITOR'),
}

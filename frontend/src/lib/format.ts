import type { BatchStatus, TrialGroup } from '../types'

export const GROUP_LABEL: Record<TrialGroup, string> = {
  ACTIVE_DRUG: 'Active drug',
  PLACEBO: 'Placebo',
}

export const STATUS_LABEL: Record<BatchStatus, string> = {
  IN_TRANSIT: 'In transit',
  DELIVERED: 'Delivered',
  RECALLED: 'Recalled',
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit',
  })
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  return new Date(iso + (iso.length === 10 ? 'T00:00:00' : '')).toLocaleDateString(undefined, {
    year: 'numeric', month: 'short', day: '2-digit',
  })
}

export function fmtNum(n: number | null | undefined, digits = 1): string {
  return n === null || n === undefined ? '—' : n.toFixed(digits)
}

/** Value for <input type="datetime-local"> in the browser's local time. */
export function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ')
}

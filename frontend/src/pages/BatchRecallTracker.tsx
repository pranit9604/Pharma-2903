import { AlertTriangle, Lock, Package, PackageCheck, PackageX, PenLine, RefreshCw, Snowflake, Thermometer, Truck } from 'lucide-react'
import { useState } from 'react'
import { api } from '../api/client'
import { Alert, Button, Card, Empty, Field, Input, KpiCard, Modal, PageHeader, Select, Spinner, StatusBadge, td, th } from '../components/ui'
import { useApp } from '../context'
import { useAsync } from '../hooks/useAsync'
import { cx, fmtDate, fmtDateTime } from '../lib/format'
import { can } from '../lib/permissions'
import type { Batch, BatchStatus, RecallResult } from '../types'

const REASONS = [
  'Cold-chain excursion: temperature logger out of range',
  'Out-of-specification result on stability testing',
  'Packaging/labelling error: kit randomisation code mismatch',
  'Suspected contamination: particulate matter observed',
]

export default function BatchRecallTracker() {
  const { sites, siteName, user } = useApp()
  const canRecall = can.recallBatches(user)
  const [site, setSite] = useState('')
  const [status, setStatus] = useState<BatchStatus | ''>('')
  const { data, error, loading, reload } = useAsync(() => api.batches({ hospital_site: site, status }), [site, status])
  const all = useAsync(() => api.batches(), [])

  const [target, setTarget] = useState<Batch | null>(null)
  const [result, setResult] = useState<RecallResult | null>(null)

  const counts = (s: BatchStatus) => all.data?.items.filter((b) => b.status === s).length ?? 0
  const units = all.data?.items.filter((b) => b.status !== 'RECALLED').reduce((n, b) => n + b.quantity_units, 0) ?? 0

  return (
    <>
      <PageHeader title="Drug Batch & Recall Tracker"
        subtitle="Investigational product inventory across sites. A recall is permanent and recorded in the audit trail."
        actions={<Button variant="secondary" onClick={() => { void reload(); void all.reload() }} loading={loading}>
          {!loading && <RefreshCw className="size-4" />} Refresh
        </Button>} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Usable units" value={units.toLocaleString()} icon={<Package className="size-4" />} tone="teal" hint="Excludes recalled stock" />
        <KpiCard label="In transit" value={counts('IN_TRANSIT')} icon={<Truck className="size-4" />} />
        <KpiCard label="Delivered" value={counts('DELIVERED')} icon={<PackageCheck className="size-4" />} />
        <KpiCard label="Recalled" value={counts('RECALLED')} icon={<PackageX className="size-4" />} tone={counts('RECALLED') ? 'rose' : 'slate'} />
      </div>

      {result && (
        <div className="mt-6">
          <Alert tone="warning" title={`Recall issued: ${result.batch.batch_number}`} onClose={() => setResult(null)}>
            <p>{result.message}</p>
            <ul className="mt-2 space-y-1">
              {result.affected_sites.map((s) => (
                <li key={s.site_code} className="flex flex-wrap items-center gap-x-2">
                  <span className="font-mono text-xs">{s.site_code}</span>
                  <span className="font-medium">{s.site_name}</span>
                  <span className="text-xs">{s.city}, {s.country} · {s.enrolled_patients} enrolled patients to review</span>
                </li>
              ))}
            </ul>
          </Alert>
        </div>
      )}

      <Card className="mt-6" title="Batch inventory"
        actions={<div className="flex gap-2">
          <Select value={site} onChange={(e) => setSite(e.target.value)} className="w-40 py-1.5" aria-label="Filter by site">
            <option value="">All sites</option>
            {sites.map((s) => <option key={s.site_code} value={s.site_code}>{s.city}</option>)}
          </Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value as BatchStatus | '')} className="w-36 py-1.5" aria-label="Filter by status">
            <option value="">Any status</option>
            <option value="IN_TRANSIT">In transit</option><option value="DELIVERED">Delivered</option><option value="RECALLED">Recalled</option>
          </Select>
        </div>}>
        {error && <Alert tone="error">{error}</Alert>}
        {!data && loading ? <Spinner /> : data && data.items.length === 0 ? <Empty>No batches match these filters.</Empty> : data && (
          <div className="-mx-5 -my-5 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100">
              <thead className="bg-slate-50/60">
                <tr>
                  <th className={th}>Batch</th><th className={th}>Product</th><th className={th}>Site</th>
                  <th className={cx(th, 'text-right')}>Units</th><th className={th}>Storage</th><th className={th}>Expiry</th>
                  <th className={th}>Status</th><th className={cx(th, 'text-right')}>Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((b) => {
                  const frozen = Number(b.storage_temp_celsius) < 0
                  const soon = b.days_to_expiry <= 90
                  return (
                    <tr key={b.batch_number} className={cx('align-top hover:bg-slate-50/50', b.status === 'RECALLED' && 'bg-rose-50/30')}>
                      <td className={cx(td, 'whitespace-nowrap font-mono text-xs font-semibold text-slate-900')}>{b.batch_number}</td>
                      <td className={td}>{b.drug_name}</td>
                      <td className={cx(td, 'whitespace-nowrap')}>{siteName(b.hospital_site)}<span className="block text-xs text-slate-400">{b.hospital_site}</span></td>
                      <td className={cx(td, 'text-right tabular-nums')}>{b.quantity_units.toLocaleString()}</td>
                      <td className={cx(td, 'whitespace-nowrap')}>
                        <span className="inline-flex items-center gap-1">
                          {frozen ? <Snowflake className="size-3.5 text-sky-600" /> : <Thermometer className="size-3.5 text-slate-400" />}
                          {Number(b.storage_temp_celsius).toFixed(1)} °C
                        </span>
                      </td>
                      <td className={cx(td, 'whitespace-nowrap')}>
                        {fmtDate(b.expiry_date)}
                        <span className={cx('block text-xs', b.days_to_expiry < 0 ? 'font-medium text-rose-600' : soon ? 'font-medium text-amber-700' : 'text-slate-400')}>
                          {b.days_to_expiry < 0 ? 'Expired' : `${b.days_to_expiry} days left`}
                        </span>
                      </td>
                      <td className={td}>
                        <StatusBadge status={b.status} />
                        {b.status === 'RECALLED' && (
                          <p className="mt-1 max-w-56 text-xs text-rose-700" title={b.recall_reason ?? ''}>
                            {b.recall_reason}
                            <span className="block text-rose-500">{fmtDateTime(b.recalled_at)}</span>
                            {b.recalled_by && (
                              <span className="mt-0.5 flex items-center gap-1 text-rose-500"><PenLine className="size-3" /> {b.recalled_by}</span>
                            )}
                          </p>
                        )}
                      </td>
                      <td className={cx(td, 'text-right')}>
                        {canRecall ? (
                          <Button variant="danger" className="whitespace-nowrap px-2.5 py-1.5 text-xs"
                            disabled={b.status === 'RECALLED'} onClick={() => setTarget(b)}>
                            <AlertTriangle className="size-3.5" /> Trigger Batch Recall
                          </Button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-slate-400" title="Only a QA Manager can recall batches">
                            <Lock className="size-3" /> QA only
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <RecallDialog batch={target} onClose={() => setTarget(null)}
        onDone={(r) => { setTarget(null); setResult(r); void reload(); void all.reload() }} />
    </>
  )
}

function RecallDialog({ batch, onClose, onDone }: { batch: Batch | null; onClose: () => void; onDone: (r: RecallResult) => void }) {
  const { user } = useApp()
  const [reason, setReason] = useState(REASONS[0])
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  function close() {
    setPassword(''); setError(undefined); onClose()
  }

  async function confirm() {
    if (!batch) return
    setBusy(true); setError(undefined)
    try {
      onDone(await api.recallBatch(batch.batch_number, reason.trim(), password))
      setReason(REASONS[0])
      setPassword('')
    } catch (e) {
      setError((e as Error).message)
      setPassword('')
    } finally { setBusy(false) }
  }

  return (
    <Modal open={!!batch} title={`Recall ${batch?.batch_number ?? ''}?`} onClose={close}
      footer={<>
        <Button variant="secondary" onClick={close} disabled={busy}>Cancel</Button>
        <Button variant="danger" onClick={() => void confirm()} loading={busy} disabled={reason.trim().length < 10 || !password}>
          <PenLine className="size-4" /> Sign & recall
        </Button>
      </>}>
      {batch && (
        <div className="space-y-4 text-sm">
          <Alert tone="warning">
            This permanently quarantines <b>{batch.quantity_units.toLocaleString()} units</b> of {batch.drug_name} at {batch.hospital_site}.
            It cannot be undone, and it is recorded in the audit trail under your name.
          </Alert>
          <Field label="Recall reason (required)">
            <Select value={REASONS.includes(reason) ? reason : ''} onChange={(e) => setReason(e.target.value)}>
              {REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
              <option value="" disabled>Custom reason…</option>
            </Select>
          </Field>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} minLength={10} maxLength={500}
            aria-label="Recall reason details"
            className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20" />

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <PenLine className="size-3.5" /> Electronic signature
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Signing as <b className="text-slate-700">{user?.full_name}</b> ({user?.username}). Meaning of signature:
              <i> "I approve the recall of this batch for the reason stated."</i>
            </p>
            <Field label="Re-enter your password to sign" className="mt-3">
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password" required
                onKeyDown={(e) => { if (e.key === 'Enter' && password && reason.trim().length >= 10) void confirm() }} />
            </Field>
          </div>
          {error && <Alert tone="error">{error}</Alert>}
        </div>
      )}
    </Modal>
  )
}

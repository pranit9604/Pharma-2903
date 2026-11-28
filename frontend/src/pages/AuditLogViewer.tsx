import { ChevronDown, ChevronRight, Link2, Pause, Play, ShieldAlert, ShieldCheck } from 'lucide-react'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api/client'
import { Alert, Button, Card, Empty, PageHeader, Select, Spinner, td, th } from '../components/ui'
import { cx, fmtDateTime } from '../lib/format'
import type { AuditLog, ChainVerification } from '../types'

const POLL_MS = 4000
const PAGE = 50

const ACTION_STYLE: Record<string, string> = {
  INSERT: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  UPDATE: 'bg-amber-50 text-amber-700 ring-amber-200',
  DELETE: 'bg-rose-50 text-rose-700 ring-rose-200',
}

export default function AuditLogViewer() {
  const [table, setTable] = useState('')
  const [action, setAction] = useState('')
  const [rows, setRows] = useState<AuditLog[]>([])
  const [fresh, setFresh] = useState<Set<number>>(new Set())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string>()
  const [live, setLive] = useState(true)
  const [lastPoll, setLastPoll] = useState<Date>()
  const [expanded, setExpanded] = useState<number | null>(null)
  const [hasMore, setHasMore] = useState(true)
  const [chain, setChain] = useState<ChainVerification>()
  const [verifying, setVerifying] = useState(false)
  const latest = useRef<number | null>(null)

  const filters = { table_name: table || undefined, action: action || undefined }

  // Initial load / filter change
  useEffect(() => {
    let cancelled = false
    setLoading(true); setRows([]); setExpanded(null)
    api.auditLogs({ ...filters, limit: PAGE })
      .then((p) => {
        if (cancelled) return
        setRows(p.items); setHasMore(p.items.length === PAGE)
        latest.current = p.latest_id; setError(undefined); setLastPoll(new Date())
      })
      .catch((e) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false))
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, action])

  // Live polling: only rows newer than the latest id we've seen
  const poll = useCallback(async () => {
    if (latest.current === null) return
    try {
      const p = await api.auditLogs({ ...filters, after_id: latest.current, limit: 200 })
      latest.current = p.latest_id ?? latest.current
      setLastPoll(new Date()); setError(undefined)
      if (p.items.length) {
        setRows((r) => [...p.items, ...r])
        setFresh(new Set(p.items.map((i) => i.id)))
        setChain(undefined)
      }
    } catch (e) { setError((e as Error).message) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, action])

  useEffect(() => {
    if (!live) return
    const t = setInterval(() => void poll(), POLL_MS)
    return () => clearInterval(t)
  }, [live, poll])

  async function loadOlder() {
    const oldest = rows[rows.length - 1]?.id
    if (!oldest) return
    const p = await api.auditLogs({ ...filters, before_id: oldest, limit: PAGE })
    setRows((r) => [...r, ...p.items]); setHasMore(p.items.length === PAGE)
  }

  async function verify() {
    setVerifying(true)
    try { setChain(await api.verifyChain()) } catch (e) { setError((e as Error).message) } finally { setVerifying(false) }
  }

  return (
    <>
      <PageHeader title="FDA / Compliance Audit Trail"
        subtitle="Written by PostgreSQL triggers on every insert, update and delete. Append-only, with a SHA-256 hash chain."
        actions={<Button variant="secondary" onClick={() => void verify()} loading={verifying}>
          {!verifying && <Link2 className="size-4" />} Verify hash chain
        </Button>} />

      {chain && (
        <div className="mb-6">
          {chain.intact ? (
            <Alert tone="success" title="Audit trail integrity verified" onClose={() => setChain(undefined)}>
              All {chain.checked_rows.toLocaleString()} records hash-chain correctly. No tampering detected ({fmtDateTime(chain.verified_at)}).
            </Alert>
          ) : (
            <Alert tone="error" title={`Integrity failure: ${chain.problems.length} record(s)`} onClose={() => setChain(undefined)}>
              <ul className="mt-1 list-disc pl-4">
                {chain.problems.slice(0, 10).map((p) => <li key={p.audit_id}>#{p.audit_id}: {p.problem}</li>)}
              </ul>
            </Alert>
          )}
        </div>
      )}

      <Card
        title="Audit events"
        icon={chain && !chain.intact ? <ShieldAlert className="size-4 text-rose-600" /> : <ShieldCheck className="size-4" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select value={table} onChange={(e) => setTable(e.target.value)} className="w-44 py-1.5" aria-label="Filter by table">
              <option value="">All tables</option>
              <option value="clinical_readings">clinical_readings</option>
              <option value="drug_batches">drug_batches</option>
              <option value="patients">patients</option>
            </Select>
            <Select value={action} onChange={(e) => setAction(e.target.value)} className="w-32 py-1.5" aria-label="Filter by action">
              <option value="">All actions</option>
              <option value="INSERT">INSERT</option><option value="UPDATE">UPDATE</option><option value="DELETE">DELETE</option>
            </Select>
            <Button variant={live ? 'primary' : 'secondary'} className="py-1.5 text-xs" onClick={() => setLive((l) => !l)}>
              {live ? <><span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-white opacity-75" /><span className="relative inline-flex size-2 rounded-full bg-white" /></span> Live</> : <><Play className="size-3.5" /> Paused</>}
              {live && <Pause className="size-3.5 opacity-70" />}
            </Button>
          </div>
        }
      >
        {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
        {loading ? <Spinner /> : rows.length === 0 ? <Empty>No audit events match these filters.</Empty> : (
          <>
            <div className="-mx-5 -mt-5 overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100">
                <thead className="bg-slate-50/60">
                  <tr>
                    <th className={cx(th, 'w-8')} /><th className={th}>#</th><th className={th}>Timestamp</th><th className={th}>Action</th>
                    <th className={th}>Table / record</th><th className={th}>Changed fields</th><th className={th}>User</th><th className={th}>Hash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r) => {
                    const open = expanded === r.id
                    return (
                      <Fragment key={r.id}>
                        <tr onClick={() => setExpanded(open ? null : r.id)}
                          className={cx('cursor-pointer hover:bg-slate-50', fresh.has(r.id) && 'row-new', open && 'bg-slate-50')}>
                          <td className={cx(td, 'pr-0 text-slate-400')}>{open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</td>
                          <td className={cx(td, 'font-mono text-xs text-slate-500')}>{r.id}</td>
                          <td className={cx(td, 'whitespace-nowrap')}>{fmtDateTime(r.changed_at)}</td>
                          <td className={td}><span className={cx('rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ring-1 ring-inset', ACTION_STYLE[r.action])}>{r.action}</span></td>
                          <td className={td}>
                            <span className="font-medium text-slate-800">{r.table_name}</span>
                            <span className="block max-w-48 truncate font-mono text-xs text-slate-400" title={r.record_id}>{r.record_id}</span>
                          </td>
                          <td className={cx(td, 'text-xs')}>
                            {r.changed_fields?.filter((f) => f !== 'updated_at').join(', ') || <span className="text-slate-400">—</span>}
                          </td>
                          <td className={cx(td, 'whitespace-nowrap text-xs')}>
                            {r.app_user ?? <span className="text-slate-400">n/a</span>}
                            <span className="block text-slate-400">db: {r.changed_by}</span>
                          </td>
                          <td className={cx(td, 'font-mono text-xs text-slate-400')} title={r.row_hash}>{r.row_hash.slice(0, 10)}…</td>
                        </tr>
                        {open && (
                          <tr className="bg-slate-50">
                            <td colSpan={8} className="px-4 pb-4 pt-1"><AuditDetail row={r} /></td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between pt-4 text-xs text-slate-500">
              <span>{rows.length} events shown{lastPoll && ` · last checked ${lastPoll.toLocaleTimeString()}`}</span>
              {hasMore && <Button variant="ghost" className="text-xs" onClick={() => void loadOlder()}>Load older</Button>}
            </div>
          </>
        )}
      </Card>
    </>
  )
}

function AuditDetail({ row }: { row: AuditLog }) {
  if (row.action === 'UPDATE' && row.changed_fields) {
    return (
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="min-w-full text-xs">
          <thead className="bg-slate-50 text-slate-500">
            <tr><th className="px-3 py-2 text-left font-medium">Field</th><th className="px-3 py-2 text-left font-medium">Before</th><th className="px-3 py-2 text-left font-medium">After</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono">
            {row.changed_fields.map((f) => (
              <tr key={f}>
                <td className="px-3 py-2 font-sans font-medium text-slate-700">{f}</td>
                <td className="px-3 py-2 text-rose-700"><pre className="whitespace-pre-wrap break-all">{show(row.old_data?.[f])}</pre></td>
                <td className="px-3 py-2 text-emerald-700"><pre className="whitespace-pre-wrap break-all">{show(row.new_data?.[f])}</pre></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
  return (
    <pre className="max-h-72 overflow-auto rounded-lg border border-slate-200 bg-white p-3 font-mono text-xs text-slate-700">
      {JSON.stringify(row.new_data ?? row.old_data, null, 2)}
    </pre>
  )
}

const show = (v: unknown) => (v === undefined || v === null ? 'null' : typeof v === 'object' ? JSON.stringify(v, null, 2) : String(v))

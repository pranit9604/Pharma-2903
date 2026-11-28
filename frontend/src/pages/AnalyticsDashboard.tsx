import { AlertOctagon, FlaskConical, HeartPulse, RefreshCw, Users } from 'lucide-react'
import { useState } from 'react'
import { api } from '../api/client'
import { Alert, Button, Card, GroupBadge, KpiCard, PageHeader, Select, Spinner, td, th } from '../components/ui'
import { useApp } from '../context'
import { useAsync } from '../hooks/useAsync'
import { cx, fmtDateTime, fmtNum } from '../lib/format'
import type { TrialGroupSummary } from '../types'

type Metric = {
  label: string
  unit?: string
  get: (g: TrialGroupSummary) => number | null
  digits?: number
  /** Reference range used to flag out-of-range averages */
  range?: [number, number]
  /** If true, a higher value in the active arm is unfavourable (red delta) */
  higherIsWorse?: boolean
}

const METRICS: Metric[] = [
  { label: 'Patients enrolled', get: (g) => g.patients, digits: 0 },
  { label: 'Readings captured', get: (g) => g.readings, digits: 0 },
  { label: 'Avg WBC count', unit: '×10⁹/L', get: (g) => g.avg_wbc_count, digits: 2, range: [4.0, 11.0] },
  { label: 'Avg heart rate', unit: 'bpm', get: (g) => g.avg_heart_rate, range: [60, 100] },
  { label: 'Avg systolic BP', unit: 'mmHg', get: (g) => g.avg_systolic, range: [90, 140] },
  { label: 'Avg diastolic BP', unit: 'mmHg', get: (g) => g.avg_diastolic, range: [60, 90] },
  { label: 'Adverse events', get: (g) => g.adverse_events, digits: 0, higherIsWorse: true },
  { label: 'Serious AEs (SAE)', get: (g) => g.serious_adverse_events, digits: 0, higherIsWorse: true },
  { label: 'Patients with ≥1 AE', get: (g) => g.patients_with_adverse_events, digits: 0, higherIsWorse: true },
  { label: 'AEs per patient', get: (g) => g.adverse_events_per_patient, digits: 2, higherIsWorse: true },
]

export default function AnalyticsDashboard() {
  const { sites } = useApp()
  const [site, setSite] = useState('')
  const { data, error, loading, reload } = useAsync(() => api.trialSummary(site || undefined), [site])

  const active = data?.groups.find((g) => g.trial_group === 'ACTIVE_DRUG')
  const placebo = data?.groups.find((g) => g.trial_group === 'PLACEBO')
  const totalAe = (active?.adverse_events ?? 0) + (placebo?.adverse_events ?? 0)
  const totalSae = (active?.serious_adverse_events ?? 0) + (placebo?.serious_adverse_events ?? 0)

  return (
    <>
      <PageHeader
        title="Clinical Trial Analytics"
        subtitle="Blinded arm comparison: active drug vs placebo, aggregated live from clinical readings"
        actions={<>
          <Select value={site} onChange={(e) => setSite(e.target.value)} className="w-56" aria-label="Filter by site">
            <option value="">All sites</option>
            {sites.map((s) => <option key={s.site_code} value={s.site_code}>{s.city} · {s.site_code}</option>)}
          </Select>
          <Button variant="secondary" onClick={() => void reload()} loading={loading}>
            {!loading && <RefreshCw className="size-4" />} Refresh
          </Button>
        </>}
      />

      {error && <div className="mb-6"><Alert tone="error" title="Could not load trial summary">{error}</Alert></div>}

      {!data && loading ? <Spinner /> : data && active && placebo && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Patients enrolled" value={data.total_patients} icon={<Users className="size-4" />} tone="teal"
              hint={`${active.patients} active · ${placebo.patients} placebo`} />
            <KpiCard label="Readings captured" value={data.total_readings} icon={<HeartPulse className="size-4" />}
              hint={`${fmtNum(data.total_patients ? data.total_readings / data.total_patients : null)} visits / patient`} />
            <KpiCard label="Adverse events" value={totalAe} icon={<FlaskConical className="size-4" />} tone="amber"
              hint={`${active.adverse_events} active · ${placebo.adverse_events} placebo`} />
            <KpiCard label="Serious AEs" value={totalSae} icon={<AlertOctagon className="size-4" />}
              tone={totalSae > 0 ? 'rose' : 'slate'}
              hint={totalSae > 0 ? 'Expedited reporting may be required' : 'None reported'} />
          </div>

          <div className="mt-6 grid gap-6 xl:grid-cols-3">
            <Card title="Arm comparison" className="xl:col-span-2"
              actions={<span className="text-xs text-slate-400">Updated {fmtDateTime(data.generated_at)}</span>}>
              <div className="-mx-5 -my-5 overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-100">
                  <thead className="bg-slate-50/60">
                    <tr>
                      <th className={th}>Metric</th>
                      <th className={cx(th, 'text-right')}><GroupBadge group="ACTIVE_DRUG" /></th>
                      <th className={cx(th, 'text-right')}><GroupBadge group="PLACEBO" /></th>
                      <th className={cx(th, 'text-right')}>Δ Active − Placebo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {METRICS.map((m) => {
                      const a = m.get(active), p = m.get(placebo)
                      const delta = a !== null && p !== null ? a - p : null
                      const out = (v: number | null) => m.range && v !== null && (v < m.range[0] || v > m.range[1])
                      const deltaTone = delta === null || delta === 0 || !m.higherIsWorse ? 'text-slate-500'
                        : delta > 0 ? 'text-rose-600' : 'text-emerald-600'
                      return (
                        <tr key={m.label} className="hover:bg-slate-50/50">
                          <td className={td}>
                            <span className="font-medium text-slate-800">{m.label}</span>
                            {m.unit && <span className="ml-1 text-xs text-slate-400">{m.unit}</span>}
                            {m.range && <span className="ml-2 text-[11px] text-slate-400">ref {m.range[0]}–{m.range[1]}</span>}
                          </td>
                          <td className={cx(td, 'text-right tabular-nums', out(a) && 'font-semibold text-amber-700')}>{fmtNum(a, m.digits)}</td>
                          <td className={cx(td, 'text-right tabular-nums', out(p) && 'font-semibold text-amber-700')}>{fmtNum(p, m.digits)}</td>
                          <td className={cx(td, 'text-right tabular-nums', deltaTone)}>
                            {delta === null ? '—' : `${delta > 0 ? '+' : ''}${fmtNum(delta, m.digits)}`}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card title="Safety signal: AEs per patient">
              <ArmBars active={active.adverse_events_per_patient} placebo={placebo.adverse_events_per_patient} digits={2} />
              <div className="mt-6 border-t border-slate-100 pt-5">
                <p className="mb-3 text-xs font-medium uppercase tracking-wide text-slate-500">Mean WBC (×10⁹/L)</p>
                <ArmBars active={active.avg_wbc_count} placebo={placebo.avg_wbc_count} digits={2} max={11} />
                <p className="mt-3 text-xs text-slate-500">
                  Reference range 4.0–11.0. A lower mean in the active arm may indicate drug-related myelosuppression.
                </p>
              </div>
            </Card>
          </div>
        </>
      )}
    </>
  )
}

function ArmBars({ active, placebo, digits, max }: { active: number | null; placebo: number | null; digits: number; max?: number }) {
  const top = max ?? Math.max(active ?? 0, placebo ?? 0, 0.0001)
  const rows = [
    { label: 'Active drug', v: active, color: 'bg-indigo-500' },
    { label: 'Placebo', v: placebo, color: 'bg-slate-400' },
  ]
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <div key={r.label}>
          <div className="mb-1 flex justify-between text-xs">
            <span className="text-slate-600">{r.label}</span>
            <span className="font-medium tabular-nums text-slate-900">{fmtNum(r.v, digits)}</span>
          </div>
          <div className="h-2.5 rounded-full bg-slate-100">
            <div className={cx('h-full rounded-full', r.color)} style={{ width: `${Math.min(100, ((r.v ?? 0) / top) * 100)}%` }} />
          </div>
        </div>
      ))}
    </div>
  )
}

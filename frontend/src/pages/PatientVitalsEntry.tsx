import { ClipboardPlus, HeartPulse, Plus, Trash2, UserPlus } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { api } from '../api/client'
import { Alert, Button, Card, Empty, Field, GroupBadge, Input, PageHeader, Select, Spinner, td, th } from '../components/ui'
import { useApp } from '../context'
import { useAsync } from '../hooks/useAsync'
import { cx, fmtDateTime, toLocalInput } from '../lib/format'
import { can } from '../lib/permissions'
import type { AdverseEvent, Patient, Severity, TrialGroup } from '../types'

type Msg = { tone: 'success' | 'error'; text: string } | null

export default function PatientVitalsEntry() {
  const { user, siteName } = useApp()
  const patients = useAsync(() => api.patients({ limit: 500 }), [])
  const [selected, setSelected] = useState('')
  const canWrite = can.enrolPatients(user)
  const scope = user?.site_code ? `${siteName(user.site_code)} site only` : 'all sites'

  if (!canWrite) {
    return (
      <>
        <PageHeader title="Patients & Vitals"
          subtitle={`Read-only monitoring view of patient readings across ${scope}.`}
          actions={
            <Select value={selected} onChange={(e) => setSelected(e.target.value)} className="w-64" aria-label="Filter by patient">
              <option value="">All patients</option>
              {(patients.data?.items ?? []).map((p) => <option key={p.id} value={p.patient_code}>{p.patient_code} · {p.hospital_site}</option>)}
            </Select>
          } />
        <div className="mb-6"><Alert tone="warning">Your role is read-only. Only site investigators can enrol patients or record vitals.</Alert></div>
        <RecentReadings patientCode={selected} patients={patients.data?.items ?? []} />
      </>
    )
  }

  return (
    <>
      <PageHeader title="Patients & Vitals Entry"
        subtitle={`Enrol pseudonymised participants and capture visit vitals (${scope}). Every save is written to the audit trail under your name.`} />
      <div className="grid gap-6 xl:grid-cols-5">
        <div className="xl:col-span-2">
          <RegisterPatient onCreated={(p) => { void patients.reload(); setSelected(p.patient_code) }} />
        </div>
        <div className="xl:col-span-3">
          <RecordReading patients={patients.data?.items ?? []} selected={selected} onSelect={setSelected} />
        </div>
      </div>
      <div className="mt-6">
        <RecentReadings patientCode={selected} patients={patients.data?.items ?? []} />
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ enrolment */
function RegisterPatient({ onCreated }: { onCreated: (p: Patient) => void }) {
  const { sites: allSites, user } = useApp()
  const sites = user?.site_code ? allSites.filter((s) => s.site_code === user.site_code) : allSites
  const [site, setSite] = useState('')
  const [group, setGroup] = useState<TrialGroup>('ACTIVE_DRUG')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<Msg>(null)

  useEffect(() => { if (!site && sites.length) setSite(sites[0].site_code) }, [sites, site])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setMsg(null)
    try {
      const p = await api.createPatient({ hospital_site: site, trial_group: group, patient_code: code.trim() || undefined })
      setMsg({ tone: 'success', text: `Enrolled ${p.patient_code} at ${site}.` })
      setCode('')
      onCreated(p)
    } catch (err) {
      setMsg({ tone: 'error', text: (err as Error).message })
    } finally { setBusy(false) }
  }

  return (
    <Card title="Register patient" icon={<UserPlus className="size-4" />}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Hospital site">
          <Select value={site} onChange={(e) => setSite(e.target.value)} required disabled={sites.length === 1}>
            {sites.map((s) => <option key={s.site_code} value={s.site_code}>{s.site_name} ({s.city})</option>)}
          </Select>
        </Field>

        <fieldset>
          <legend className="mb-1 text-xs font-medium text-slate-600">Randomised arm</legend>
          <div className="grid grid-cols-2 gap-2">
            {(['ACTIVE_DRUG', 'PLACEBO'] as TrialGroup[]).map((g) => (
              <label key={g} className={cx(
                'flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition',
                group === g ? 'border-teal-600 bg-teal-50 text-teal-900 ring-1 ring-teal-600' : 'border-slate-300 hover:bg-slate-50',
              )}>
                <input type="radio" name="group" value={g} checked={group === g} onChange={() => setGroup(g)} className="accent-teal-700" />
                {g === 'ACTIVE_DRUG' ? 'Active drug' : 'Placebo'}
              </label>
            ))}
          </div>
        </fieldset>

        <Field label="Patient code (optional)" hint="Leave blank to auto-assign the next PT-xxxx code.">
          <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="PT-1019" pattern="PT-[0-9]{4,6}" title="Format: PT- followed by 4–6 digits" />
        </Field>

        {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
        <Button type="submit" loading={busy} className="w-full"><UserPlus className="size-4" /> Enrol patient</Button>
      </form>
    </Card>
  )
}

/* -------------------------------------------------------------------- vitals */
const emptyAe = (): AdverseEvent => ({ term: '', severity: 'MILD', serious: false })

function RecordReading({ patients, selected, onSelect }: {
  patients: Patient[]; selected: string; onSelect: (code: string) => void
}) {
  const [recordedAt, setRecordedAt] = useState(() => toLocalInput(new Date()))
  // Untouched = "now": the input only has minute precision, so sending its value
  // could land a few seconds before a just-enrolled patient's enrolment time.
  const [timeTouched, setTimeTouched] = useState(false)
  const [sys, setSys] = useState('120')
  const [dia, setDia] = useState('80')
  const [hr, setHr] = useState('72')
  const [wbc, setWbc] = useState('6.5')
  const [aes, setAes] = useState<AdverseEvent[]>([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<Msg>(null)

  const patient = patients.find((p) => p.patient_code === selected)

  // New patient selected: reset the visit time to now
  useEffect(() => { setRecordedAt(toLocalInput(new Date())); setTimeTouched(false) }, [selected])

  function updateAe(i: number, patch: Partial<AdverseEvent>) {
    setAes((list) => list.map((ae, j) => (j === i ? { ...ae, ...patch } : ae)))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setMsg(null)
    if (Number(sys) <= Number(dia)) { setMsg({ tone: 'error', text: 'Systolic must be greater than diastolic.' }); return }
    setBusy(true)
    try {
      const r = await api.createReading({
        patient_code: selected,
        recorded_at: (timeTouched ? new Date(recordedAt) : new Date()).toISOString(),
        vitals: {
          bp: { systolic: Number(sys), diastolic: Number(dia) },
          heart_rate: Number(hr),
          wbc_count: Number(wbc),
          adverse_events: aes.map((a) => ({ ...a, term: a.term.trim() })),
        },
      })
      const sae = r.vitals.adverse_events.some((a) => a.serious)
      setMsg({ tone: 'success', text: `Reading saved for ${r.patient_code}${sae ? '. SAE recorded: notify the sponsor within 24h.' : '.'}` })
      setAes([])
      setRecordedAt(toLocalInput(new Date()))
      setTimeTouched(false)
      window.dispatchEvent(new CustomEvent('reading-saved'))
    } catch (err) {
      setMsg({ tone: 'error', text: (err as Error).message })
    } finally { setBusy(false) }
  }

  return (
    <Card title="Record clinical reading" icon={<HeartPulse className="size-4" />}>
      <form onSubmit={submit} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Patient">
            <Select value={selected} onChange={(e) => onSelect(e.target.value)} required>
              <option value="" disabled>Select patient…</option>
              {patients.map((p) => <option key={p.id} value={p.patient_code}>{p.patient_code} · {p.hospital_site}</option>)}
            </Select>
          </Field>
          <Field label="Visit date & time">
            <Input type="datetime-local" value={recordedAt} required
              onChange={(e) => { setRecordedAt(e.target.value); setTimeTouched(true) }}
              min={patient ? toLocalInput(new Date(patient.enrolled_at)) : undefined} />
          </Field>
        </div>
        {patient && (
          <p className="-mt-2 flex items-center gap-2 text-xs text-slate-500">
            <GroupBadge group={patient.trial_group} /> Enrolled {fmtDateTime(patient.enrolled_at)}
          </p>
        )}

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Field label="Systolic (mmHg)"><Input type="number" min={50} max={260} value={sys} onChange={(e) => setSys(e.target.value)} required /></Field>
          <Field label="Diastolic (mmHg)"><Input type="number" min={30} max={160} value={dia} onChange={(e) => setDia(e.target.value)} required /></Field>
          <Field label="Heart rate (bpm)"><Input type="number" min={20} max={250} value={hr} onChange={(e) => setHr(e.target.value)} required /></Field>
          <Field label="WBC (×10⁹/L)"><Input type="number" min={0} max={100} step={0.1} value={wbc} onChange={(e) => setWbc(e.target.value)} required /></Field>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">Adverse events ({aes.length})</span>
            <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => setAes((l) => [...l, emptyAe()])}>
              <Plus className="size-3.5" /> Add event
            </Button>
          </div>
          {aes.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 px-3 py-3 text-center text-xs text-slate-400">No adverse events reported at this visit</p>
          ) : (
            <div className="space-y-2">
              {aes.map((ae, i) => (
                <div key={i} className={cx('grid grid-cols-12 items-center gap-2 rounded-lg border p-2',
                  ae.serious ? 'border-rose-200 bg-rose-50/50' : 'border-slate-200')}>
                  <Input className="col-span-12 sm:col-span-5" placeholder="MedDRA term, e.g. Nausea" value={ae.term}
                    onChange={(e) => updateAe(i, { term: e.target.value })} required minLength={2} aria-label="Adverse event term" />
                  <Select className="col-span-5 sm:col-span-3" value={ae.severity} aria-label="Severity"
                    onChange={(e) => updateAe(i, { severity: e.target.value as Severity })}>
                    <option value="MILD">Mild</option><option value="MODERATE">Moderate</option><option value="SEVERE">Severe</option>
                  </Select>
                  <label className="col-span-5 flex items-center gap-1.5 text-xs font-medium text-slate-700 sm:col-span-3">
                    <input type="checkbox" checked={ae.serious} onChange={(e) => updateAe(i, { serious: e.target.checked })} className="accent-rose-600" />
                    Serious (SAE)
                  </label>
                  <button type="button" onClick={() => setAes((l) => l.filter((_, j) => j !== i))}
                    className="col-span-2 justify-self-end p-1 text-slate-400 hover:text-rose-600 sm:col-span-1" aria-label="Remove event">
                    <Trash2 className="size-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
        <Button type="submit" loading={busy} disabled={!selected}><ClipboardPlus className="size-4" /> Save reading</Button>
      </form>
    </Card>
  )
}

/* ---------------------------------------------------------- recent readings */
function RecentReadings({ patientCode, patients }: { patientCode: string; patients: Patient[] }) {
  const { data, error, loading, reload } = useAsync(
    () => api.readings({ patient_code: patientCode || undefined, limit: 10 }), [patientCode])

  useEffect(() => {
    const h = () => void reload()
    window.addEventListener('reading-saved', h)
    return () => window.removeEventListener('reading-saved', h)
  }, [reload])

  const group = (code: string) => patients.find((p) => p.patient_code === code)?.trial_group

  return (
    <Card title={patientCode ? `Recent readings · ${patientCode}` : 'Recent readings · all patients'}
      actions={data && <span className="text-xs text-slate-400">{data.total} total</span>}>
      {error && <Alert tone="error">{error}</Alert>}
      {!data && loading ? <Spinner /> : data && data.items.length === 0 ? <Empty>No readings yet.</Empty> : data && (
        <div className="-mx-5 -my-5 overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-100">
            <thead className="bg-slate-50/60">
              <tr>
                <th className={th}>Recorded</th><th className={th}>Patient</th><th className={th}>BP</th>
                <th className={th}>HR</th><th className={th}>WBC</th><th className={th}>Adverse events</th><th className={th}>By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.items.map((r) => {
                const g = group(r.patient_code)
                const wbcLow = r.vitals.wbc_count < 4
                return (
                  <tr key={r.id} className="hover:bg-slate-50/50">
                    <td className={cx(td, 'whitespace-nowrap')}>{fmtDateTime(r.recorded_at)}</td>
                    <td className={cx(td, 'whitespace-nowrap')}>
                      <span className="font-mono text-xs font-medium">{r.patient_code}</span>
                      {g && <span className="ml-2"><GroupBadge group={g} /></span>}
                    </td>
                    <td className={cx(td, 'tabular-nums')}>{r.vitals.bp.systolic}/{r.vitals.bp.diastolic}</td>
                    <td className={cx(td, 'tabular-nums')}>{r.vitals.heart_rate}</td>
                    <td className={cx(td, 'tabular-nums', wbcLow && 'font-semibold text-amber-700')}>{r.vitals.wbc_count.toFixed(1)}</td>
                    <td className={td}>
                      {r.vitals.adverse_events.length === 0 ? <span className="text-slate-400">None</span> : (
                        <div className="flex flex-wrap gap-1">
                          {r.vitals.adverse_events.map((a, i) => (
                            <span key={i} className={cx('rounded px-1.5 py-0.5 text-xs',
                              a.serious ? 'bg-rose-100 font-medium text-rose-800' : 'bg-amber-50 text-amber-800')}>
                              {a.term} · {a.severity.toLowerCase()}{a.serious && ' · SAE'}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className={cx(td, 'whitespace-nowrap text-xs text-slate-500')}>{r.recorded_by}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

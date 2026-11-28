import { Activity, KeyRound, LogIn, ShieldCheck } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { Alert, Button, Field, Input } from '../components/ui'
import { useApp } from '../context'
import { cx } from '../lib/format'
import { ROLE_LABEL } from '../lib/permissions'
import type { Role } from '../types'

// Seeded accounts from backend/db/init/04_seed.sql. Shown in dev builds only.
const DEMO_ACCOUNTS: { username: string; name: string; role: Role; scope: string }[] = [
  { username: 'dr.kulkarni@pun01', name: 'Dr. Anjali Kulkarni', role: 'INVESTIGATOR', scope: 'Pune' },
  { username: 'dr.chen@nyc01', name: 'Dr. Michael Chen', role: 'INVESTIGATOR', scope: 'New York' },
  { username: 'dr.okafor@lon01', name: 'Dr. Grace Okafor', role: 'INVESTIGATOR', scope: 'London' },
  { username: 'qa.release@sponsor', name: 'Priya Nair', role: 'QA_MANAGER', scope: 'All sites' },
  { username: 'auditor@regulator', name: 'Daniel Moore', role: 'AUDITOR', scope: 'All sites · read-only' },
]

export default function Login() {
  const { user, login, logoutReason } = useApp()
  const location = useLocation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const passwordRef = useRef<HTMLInputElement>(null)

  const from = (location.state as { from?: string } | null)?.from ?? '/'
  if (user) return <Navigate to={from} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(undefined)
    try {
      await login(username.trim(), password)
    } catch (err) {
      setError((err as Error).message)
      setPassword('')
    } finally { setBusy(false) }
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-gradient-to-br from-slate-50 to-teal-50/60 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-teal-700 text-white shadow-sm">
            <Activity className="size-5" />
          </div>
          <div>
            <p className="font-semibold text-slate-900">CTX-417 Phase II</p>
            <p className="text-xs text-slate-500">Trial & Supply Console</p>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 className="text-lg font-semibold text-slate-900">Sign in to CTMS</h1>
          <p className="mt-1 text-sm text-slate-500">Use your study account. All activity is attributed to you in the audit trail.</p>

          <form onSubmit={submit} className="mt-6 space-y-4">
            {logoutReason && !error && <Alert tone="warning">{logoutReason}</Alert>}
            <Field label="Username">
              <Input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username"
                autoFocus required placeholder="name@site" />
            </Field>
            <Field label="Password">
              <Input ref={passwordRef} type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password" required />
            </Field>
            {error && <Alert tone="error">{error}</Alert>}
            <Button type="submit" loading={busy} className="w-full py-2.5">
              {!busy && <LogIn className="size-4" />} Sign in
            </Button>
          </form>

          <p className="mt-5 flex items-start gap-2 text-xs text-slate-400">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
            After 5 failed attempts the account is locked for 15 minutes. Sessions expire after 8 hours.
          </p>
        </div>

        {import.meta.env.DEV && (
          <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white/70 p-4">
            <p className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <KeyRound className="size-3.5" /> Demo accounts (dev build only)
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Click one to fill in the username. The shared demo password is in the README.
            </p>
            <div className="mt-3 grid gap-1.5">
              {DEMO_ACCOUNTS.map((a) => (
                <button key={a.username} type="button"
                  onClick={() => { setUsername(a.username); passwordRef.current?.focus() }}
                  className={cx('flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-sm transition',
                    username === a.username ? 'border-teal-600 bg-teal-50' : 'border-slate-200 bg-white hover:bg-slate-50')}>
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-slate-800">{a.name}</span>
                    <span className="block truncate font-mono text-xs text-slate-500">{a.username}</span>
                  </span>
                  <span className="shrink-0 text-right text-xs">
                    <span className="block font-medium text-teal-800">{ROLE_LABEL[a.role]}</span>
                    <span className="block text-slate-400">{a.scope}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

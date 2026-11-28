import { Activity, ArrowRight, Eye, EyeOff, FileLock2, Globe2, KeyRound, Lock, PenLine, ShieldCheck, User } from 'lucide-react'
import { useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { Alert, Button } from '../components/ui'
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
  { username: 'auditor@regulator', name: 'Daniel Moore', role: 'AUDITOR', scope: 'Read-only' },
]

const ROLE_TONE: Record<Role, string> = {
  INVESTIGATOR: 'bg-teal-100 text-teal-800',
  QA_MANAGER: 'bg-amber-100 text-amber-800',
  AUDITOR: 'bg-indigo-100 text-indigo-800',
}

const FEATURES = [
  { icon: FileLock2, title: 'Tamper-evident audit trail', text: 'Every change is written by the database and hash-chained.' },
  { icon: PenLine, title: 'Electronic signatures', text: 'Batch recalls are signed under 21 CFR Part 11.' },
  { icon: Globe2, title: 'Site-scoped access', text: 'Investigators only see patients at their own site.' },
]

const initials = (name: string) => name.replace(/^Dr\.\s*/, '').split(' ').map((p) => p[0]).slice(0, 2).join('')

export default function Login() {
  const { user, login, logoutReason } = useApp()
  const location = useLocation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [capsLock, setCapsLock] = useState(false)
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
      passwordRef.current?.focus()
    } finally { setBusy(false) }
  }

  const trackCaps = (e: KeyboardEvent<HTMLInputElement>) => setCapsLock(e.getModifierState('CapsLock'))

  return (
    <div className="flex min-h-full bg-white">
      {/* Brand panel (desktop) */}
      <aside className="relative hidden w-[46%] max-w-2xl flex-col justify-between overflow-hidden bg-gradient-to-br from-teal-900 via-teal-800 to-cyan-900 p-10 text-white lg:flex xl:p-14">
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{ backgroundImage: 'linear-gradient(white 1px, transparent 1px), linear-gradient(90deg, white 1px, transparent 1px)', backgroundSize: '32px 32px' }} />
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-cyan-400/20 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-32 -left-20 size-96 rounded-full bg-teal-300/10 blur-3xl" />

        <Brand dark />

        <div className="relative">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-200">Phase II · Randomised · Double-blind</p>
          <h2 className="mt-3 text-3xl font-semibold leading-tight xl:text-4xl">
            Clinical data and drug supply in one validated console.
          </h2>
          <ul className="mt-10 space-y-5">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15 backdrop-blur">
                  <Icon className="size-5 text-teal-100" />
                </span>
                <span>
                  <span className="block font-medium">{title}</span>
                  <span className="block text-sm text-teal-100/75">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative flex flex-wrap items-center gap-2 text-xs text-teal-100/80">
          {['Pune', 'New York', 'London'].map((c) => (
            <span key={c} className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 ring-1 ring-white/15">
              <span className="size-1.5 rounded-full bg-emerald-300" /> {c}
            </span>
          ))}
          <span className="ml-auto">21 CFR Part 11 · GCP</span>
        </div>
      </aside>

      {/* Form panel */}
      <main className="flex flex-1 flex-col items-center justify-center bg-gradient-to-b from-slate-50 to-white px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-10 lg:hidden"><Brand /></div>

          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Welcome back</h1>
          <p className="mt-1.5 text-sm text-slate-500">Sign in with your study account. Everything you do is recorded in the audit trail under your name.</p>

          <form onSubmit={submit} className="mt-8 space-y-5" noValidate={false}>
            {logoutReason && !error && <Alert tone="warning">{logoutReason}</Alert>}

            <LoginField label="Username" icon={<User className="size-4" />}>
              <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username"
                autoFocus required placeholder="name@site" spellCheck={false} autoCapitalize="none"
                className={inputCls} />
            </LoginField>

            <LoginField label="Password" icon={<Lock className="size-4" />}
              trailing={
                <button type="button" onClick={() => setShowPassword((s) => !s)}
                  className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-2 focus-visible:outline-teal-600"
                  aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword}>
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              }>
              <input ref={passwordRef} type={showPassword ? 'text' : 'password'} value={password}
                onChange={(e) => setPassword(e.target.value)} onKeyUp={trackCaps} onKeyDown={trackCaps}
                onBlur={() => setCapsLock(false)} autoComplete="current-password" required placeholder="••••••••••"
                className={cx(inputCls, 'pr-11')} />
            </LoginField>
            {capsLock && <p className="-mt-3 text-xs font-medium text-amber-700">Caps Lock is on</p>}

            {error && <Alert tone="error">{error}</Alert>}

            <Button type="submit" loading={busy} disabled={!username.trim() || !password}
              className="group w-full rounded-xl py-3 text-[15px] shadow-sm shadow-teal-900/20">
              Sign in {!busy && <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />}
            </Button>
          </form>

          <div className="mt-6 flex items-start gap-2.5 rounded-xl bg-slate-50 px-3.5 py-3 text-xs text-slate-500 ring-1 ring-slate-200/70">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-teal-700" />
            <span>5 failed attempts lock the account for 15 minutes. Sessions end after 8 hours.</span>
          </div>

          {import.meta.env.DEV && (
            <section className="mt-10">
              <div className="flex items-center gap-3">
                <span className="h-px flex-1 bg-slate-200" />
                <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <KeyRound className="size-3.5" /> Demo accounts · dev only
                </span>
                <span className="h-px flex-1 bg-slate-200" />
              </div>
              <p className="mt-2 text-center text-xs text-slate-400">Pick one to fill the username. The password is in the README.</p>
              <div className="mt-4 grid gap-2">
                {DEMO_ACCOUNTS.map((a) => {
                  const active = username === a.username
                  return (
                    <button key={a.username} type="button"
                      onClick={() => { setUsername(a.username); setError(undefined); passwordRef.current?.focus() }}
                      className={cx('flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition',
                        active ? 'border-teal-600 bg-teal-50/70 ring-2 ring-teal-600/15' : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm')}>
                      <span className={cx('flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold', ROLE_TONE[a.role])}>
                        {initials(a.name)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-800">{a.name}</span>
                        <span className="block truncate font-mono text-[11px] text-slate-500">{a.username}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className={cx('inline-block rounded-full px-2 py-0.5 text-[11px] font-medium', ROLE_TONE[a.role])}>{ROLE_LABEL[a.role]}</span>
                        <span className="mt-0.5 block text-[11px] text-slate-400">{a.scope}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  )
}

const inputCls = 'block w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 shadow-xs transition focus:border-teal-600 focus:outline-none focus:ring-4 focus:ring-teal-600/15'

function LoginField({ label, icon, trailing, children }: { label: string; icon: ReactNode; trailing?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
      <span className="relative block">
        <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-slate-400">{icon}</span>
        {children}
        {trailing && <span className="absolute inset-y-0 right-1.5 flex items-center">{trailing}</span>}
      </span>
    </label>
  )
}

function Brand({ dark }: { dark?: boolean }) {
  return (
    <div className="relative flex items-center gap-3">
      <div className={cx('flex size-10 items-center justify-center rounded-xl shadow-sm',
        dark ? 'bg-white/15 ring-1 ring-white/25 backdrop-blur' : 'bg-teal-700 text-white')}>
        <Activity className="size-5" />
      </div>
      <div>
        <p className={cx('font-semibold', dark ? 'text-white' : 'text-slate-900')}>CTX-417 Phase II</p>
        <p className={cx('text-xs', dark ? 'text-teal-100/70' : 'text-slate-500')}>Trial & Supply Console</p>
      </div>
    </div>
  )
}

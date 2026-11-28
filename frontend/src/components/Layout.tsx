import { Activity, BarChart3, ClipboardPlus, LogOut, Menu, Package, ShieldCheck, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { api } from '../api/client'
import { useApp } from '../context'
import { cx } from '../lib/format'
import { can, ROLE_LABEL } from '../lib/permissions'
import type { AuthUser } from '../types'

const NAV: { to: string; label: string; icon: typeof BarChart3; end?: boolean; show: (u: AuthUser | null) => boolean }[] = [
  { to: '/', label: 'Trial Analytics', icon: BarChart3, end: true, show: () => true },
  { to: '/entry', label: 'Patients & Vitals', icon: ClipboardPlus, show: can.viewClinicalData },
  { to: '/batches', label: 'Batch & Recall', icon: Package, show: () => true },
  { to: '/audit', label: 'Compliance Audit', icon: ShieldCheck, show: can.viewAuditTrail },
]

const ROLE_STYLE = {
  INVESTIGATOR: 'bg-teal-50 text-teal-800 ring-teal-200',
  QA_MANAGER: 'bg-amber-50 text-amber-800 ring-amber-200',
  AUDITOR: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
} as const

export default function Layout() {
  const { user, logout, siteName } = useApp()
  const [open, setOpen] = useState(false)
  const [dbStatus, setDbStatus] = useState<'up' | 'down' | 'checking'>('checking')
  const location = useLocation()

  useEffect(() => setOpen(false), [location.pathname])

  const current = NAV.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)))
  useEffect(() => {
    document.title = current ? `${current.label} · CTX-417` : 'CTX-417 · Clinical Trial & Supply'
  }, [current])

  useEffect(() => {
    const check = () => api.health().then(() => setDbStatus('up')).catch(() => setDbStatus('down'))
    void check()
    const t = setInterval(check, 15000)
    return () => clearInterval(t)
  }, [])

  if (!user) return null
  const initials = user.full_name.replace(/^Dr\.\s*/, '').split(/\s+/).map((p) => p[0]).slice(0, 2).join('')

  return (
    <div className="flex min-h-full">
      {/* Sidebar */}
      <aside className={cx(
        'fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform lg:translate-x-0',
        open ? 'translate-x-0' : '-translate-x-full',
      )}>
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-100 px-5">
          <div className="flex size-8 items-center justify-center rounded-lg bg-teal-700 text-white">
            <Activity className="size-4.5" />
          </div>
          <div className="leading-tight">
            <p className="text-sm font-semibold text-slate-900">CTX-417 Phase II</p>
            <p className="text-xs text-slate-500">Trial <p className="text-xs text-slate-500">Trial & Supply Console</p> Supply Hub</p>
          </div>
          <button className="ml-auto lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><X className="size-5" /></button>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV.filter((n) => n.show(user)).map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end}
              className={({ isActive }) => cx(
                'group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
                isActive ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
              )}>
              {({ isActive }) => (<>
                <span className={cx('absolute inset-y-1.5 -left-3 w-1 rounded-r-full bg-teal-600 transition-opacity', isActive ? 'opacity-100' : 'opacity-0')} />
                <Icon className={cx('size-4.5 transition', isActive ? 'text-teal-700' : 'text-slate-400 group-hover:text-slate-600')} /> {label}
              </>)}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-slate-100 p-4 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <span className={cx('size-2 rounded-full',
              dbStatus === 'up' ? 'bg-emerald-500' : dbStatus === 'down' ? 'bg-rose-500' : 'bg-slate-300')} />
            {dbStatus === 'up' ? 'API & database online' : dbStatus === 'down' ? 'API unreachable' : 'Checking…'}
          </div>
          <p className="mt-2 text-[11px] leading-snug text-slate-400">
            Every change is recorded in an append-only, hash-chained audit trail.
          </p>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden" onClick={() => setOpen(false)} />}

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6">
          <button className="lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="size-5" /></button>
          {current && (
            <p className="hidden items-center gap-2 text-sm sm:flex">
              <current.icon className="size-4 text-slate-400" />
              <span className="font-medium text-slate-800">{current.label}</span>
            </p>
          )}
          <div className="ml-auto flex min-w-0 items-center gap-3">
            <div className="hidden size-8 shrink-0 items-center justify-center rounded-full bg-teal-700 text-xs font-semibold text-white sm:flex">
              {initials}
            </div>
            <div className="min-w-0 text-right sm:text-left">
              <p className="truncate text-sm font-medium text-slate-900">{user.full_name}</p>
              <p className="flex items-center justify-end gap-1.5 text-xs text-slate-500 sm:justify-start">
                <span className={cx('shrink-0 whitespace-nowrap rounded px-1.5 py-px text-[11px] font-medium ring-1 ring-inset', ROLE_STYLE[user.role])}>
                  {ROLE_LABEL[user.role]}
                </span>
                <span className="truncate">{user.site_code ? siteName(user.site_code) : 'All sites'}</span>
              </p>
            </div>
            <button onClick={() => logout()} title="Sign out" aria-label="Sign out"
              className="flex shrink-0 items-center gap-1.5 rounded-lg p-2 text-sm text-slate-500 transition hover:bg-rose-50 hover:text-rose-700 md:px-3">
              <LogOut className="size-4.5" /> <span className="hidden md:inline">Sign out securely</span>
            </button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

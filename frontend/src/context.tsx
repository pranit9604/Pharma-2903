import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, setAccessToken, setUnauthorizedHandler } from './api/client'
import type { AuthUser, Site } from './types'

// sessionStorage: the session ends when the tab closes, and other tabs don't share it.
const SESSION_KEY = 'ctms.session'

interface Session {
  token: string
  user: AuthUser
  expiresAt: number // epoch ms
}

function loadSession(): Session | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const s = JSON.parse(raw) as Session
    return s.expiresAt > Date.now() ? s : null
  } catch {
    return null
  }
}

function saveSession(s: Session | null) {
  try {
    if (s) sessionStorage.setItem(SESSION_KEY, JSON.stringify(s))
    else sessionStorage.removeItem(SESSION_KEY)
  } catch { /* storage unavailable: session lives in memory only */ }
}

interface AppCtx {
  user: AuthUser | null
  login: (username: string, password: string) => Promise<void>
  logout: (reason?: string) => void
  logoutReason: string | null
  sites: Site[]
  siteName: (code: string) => string
}

const Ctx = createContext<AppCtx | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(() => {
    const s = loadSession()
    setAccessToken(s?.token ?? null)
    return s
  })
  const [logoutReason, setLogoutReason] = useState<string | null>(null)
  const [sites, setSites] = useState<Site[]>([])

  const logout = useCallback((reason?: string) => {
    setAccessToken(null)
    saveSession(null)
    setSession(null)
    setSites([])
    setLogoutReason(reason ?? null)
  }, [])

  const login = useCallback(async (username: string, password: string) => {
    const t = await api.login(username, password)
    const s: Session = { token: t.access_token, user: t.user, expiresAt: Date.now() + t.expires_in * 1000 }
    setAccessToken(s.token)
    saveSession(s)
    setLogoutReason(null)
    setSession(s)
  }, [])

  // The API rejected the token: sign out
  useEffect(() => {
    setUnauthorizedHandler(() => logout('Your session has ended. Please sign in again.'))
    return () => setUnauthorizedHandler(null)
  }, [logout])

  // Sign out when the token expires, without waiting for the next API call to fail
  useEffect(() => {
    if (!session) return
    const t = setTimeout(() => logout('Your session expired. Please sign in again.'),
      Math.max(0, session.expiresAt - Date.now()))
    return () => clearTimeout(t)
  }, [session, logout])

  useEffect(() => {
    if (!session) return
    api.sites().then(setSites).catch(() => setSites([]))
  }, [session])

  const value = useMemo<AppCtx>(() => ({
    user: session?.user ?? null,
    login,
    logout,
    logoutReason,
    sites,
    siteName: (code) => sites.find((x) => x.site_code === code)?.city ?? code,
  }), [session, login, logout, logoutReason, sites])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useApp(): AppCtx {
  const c = useContext(Ctx)
  if (!c) throw new Error('useApp must be used inside <AppProvider>')
  return c
}

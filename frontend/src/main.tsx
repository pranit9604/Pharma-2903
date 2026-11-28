import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import Layout from './components/Layout'
import { Restricted } from './components/ui'
import { AppProvider, useApp } from './context'
import './index.css'
import { can } from './lib/permissions'
import type { AuthUser } from './types'
import AnalyticsDashboard from './pages/AnalyticsDashboard'
import AuditLogViewer from './pages/AuditLogViewer'
import BatchRecallTracker from './pages/BatchRecallTracker'
import Login from './pages/Login'
import PatientVitalsEntry from './pages/PatientVitalsEntry'

function RequireAuth({ children }: { children: ReactNode }) {
  const { user } = useApp()
  const location = useLocation()
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return <>{children}</>
}

function RequirePermission({ allow, need, children }: {
  allow: (u: AuthUser | null) => boolean; need: string; children: ReactNode
}) {
  const { user } = useApp()
  return allow(user) ? <>{children}</> : <Restricted need={need} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route path="login" element={<Login />} />
          <Route element={<RequireAuth><Layout /></RequireAuth>}>
            <Route index element={<AnalyticsDashboard />} />
            <Route path="entry" element={
              <RequirePermission allow={can.viewClinicalData} need="Investigator or Auditor"><PatientVitalsEntry /></RequirePermission>
            } />
            <Route path="batches" element={<BatchRecallTracker />} />
            <Route path="audit" element={
              <RequirePermission allow={can.viewAuditTrail} need="QA Manager or Auditor"><AuditLogViewer /></RequirePermission>
            } />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  </StrictMode>,
)

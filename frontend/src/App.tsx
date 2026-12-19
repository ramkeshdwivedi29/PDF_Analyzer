import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/layout/AppShell'
import { DocumentsPage, SettingsPage } from './features/pages/LibraryPages'
import { GeneratorPage, NotesPage, SummariesPage } from './features/artifacts/ArtifactPages'
import { ChatPage } from './features/chat/ChatPage'
import { DashboardPage } from './features/dashboard/DashboardPage'
import { ViewerErrorBoundary } from './features/viewer/ViewerErrorBoundary'
import { AuthPage } from './features/auth/AuthPage'
import { useAuth } from './features/auth/AuthContext'

const DocumentViewerPage = lazy(() => import('./features/viewer/DocumentViewerPage').then((module) => ({ default: module.DocumentViewerPage })))

export default function App() {
  const { user, loading } = useAuth()
  if (loading) return <div className="auth-loading">Preparing your private workspace…</div>
  return <Routes>
    <Route path="/login" element={user ? <Navigate to="/" replace /> : <AuthPage mode="login" />} />
    <Route path="/register" element={user ? <Navigate to="/" replace /> : <AuthPage mode="register" />} />
    <Route element={user ? <AppShell /> : <Navigate to="/login" replace />}>
      <Route index element={<DashboardPage />} />
      <Route path="documents" element={<DocumentsPage />} />
      <Route path="documents/:documentId" element={<ViewerErrorBoundary><Suspense fallback={<div className="documents-loading"><span className="spin">◌</span> Preparing the PDF viewer…</div>}><DocumentViewerPage /></Suspense></ViewerErrorBoundary>} />
      <Route path="chat" element={<ChatPage />} />
      <Route path="summaries" element={<SummariesPage />} />
      <Route path="notes" element={<NotesPage />} />
      <Route path="questions" element={<GeneratorPage />} />
      <Route path="settings" element={<SettingsPage />} />
    </Route>
    <Route path="*" element={<Navigate to={user ? '/' : '/login'} replace />} />
  </Routes>
}

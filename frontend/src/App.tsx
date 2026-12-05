import { Navigate, Route, Routes } from 'react-router-dom'
import { AdminLayout } from './components/layout/AdminLayout'
import { AuthProvider } from './features/auth/AuthContext'
import { LoginPage } from './features/auth/LoginPage'
import { DashboardPage } from './features/dashboard/DashboardPage'
import { CategoryPage } from './features/categories/CategoryPage'
import { QuestionPage } from './features/questions/QuestionPage'
import { AssessmentPage } from './features/assessments/AssessmentPage'
import { AssessmentDetailPage } from './features/assessments/AssessmentDetailPage'
import { AssessmentFormPage } from './features/assessments/AssessmentFormPage'
import { ParticipantEntryPage } from './features/participant/ParticipantEntryPage'
import { AttemptWorkspaceSkeletonPage } from './features/participant/AttemptWorkspaceSkeletonPage'
import { ProtectedRoute, PublicOnlyRoute } from './router/guards'
import { AttemptsPage } from './features/attempts/AttemptsPage'
import { AttemptDetailPage } from './features/attempts/AttemptDetailPage'

function AppRoutes() {
  return (
    <Routes>
      <Route element={<PublicOnlyRoute />}>
        <Route path="/login" element={<LoginPage />} />
      </Route>

      <Route path="/enter" element={<ParticipantEntryPage />} />
      <Route path="/participant/attempts/:attemptId" element={<AttemptWorkspaceSkeletonPage />} />

          <Route element={<ProtectedRoute />}>
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<DashboardPage />} />
              <Route path="categories" element={<CategoryPage />} />
              <Route path="questions" element={<QuestionPage />} />
              <Route path="assessments" element={<AssessmentPage />} />
              <Route path="assessments/new" element={<AssessmentFormPage />} />
              <Route path="assessments/:id" element={<AssessmentDetailPage />} />
              <Route path="assessments/:id/edit" element={<AssessmentFormPage />} />
              <Route path="attempts" element={<AttemptsPage />} />
              <Route path="attempts/:attemptId" element={<AttemptDetailPage />} />
            </Route>
          </Route>

      <Route path="/" element={<Navigate to="/admin" replace />} />
      <Route path="*" element={<Navigate to="/admin" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  )
}